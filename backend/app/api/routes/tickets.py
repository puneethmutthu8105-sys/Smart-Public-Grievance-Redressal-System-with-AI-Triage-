"""
Ticket CRUD and submission routes.
Handles: submit, list, get, update status, assign officer, AI override,
         duplicate merge/unmerge, public tracking, resolution verification.
"""
import json
import os
from datetime import datetime, timezone
from typing import Optional, List

from fastapi import (
    APIRouter, Depends, HTTPException, Query, Request,
    UploadFile, File, Form, BackgroundTasks,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, func, or_, update
from sqlalchemy.orm import selectinload

from app.db.session import get_db
from app.models.models import (
    Ticket, TicketMedia, Department, User, TicketLink, TicketEvent,
    TicketStatus, Priority, MediaType, UserRole,
)
from app.schemas.schemas import (
    TicketCreate, TicketOut, TicketListOut, TicketStatusUpdate, TicketWorkLog,
    TicketAssign, TicketAIOverride, MediaOut, EventOut, PublicTicketStatus,
    AutoSuggestResponse, AuditVerifyOut,
)
from app.core.security import get_current_user_payload, require_officer, require_admin
from app.services.ticket_utils import generate_ticket_number, compute_sla_deadline
from app.services.audit import log_event, verify_chain
from app.services.ai_service import classify_complaint, verify_resolution, auto_suggest_category
from app.services.duplicate_service import find_duplicates, link_duplicate, encode_text
from app.services.geo_service import (
    validate_gps_capture, burn_watermark, save_upload, reverse_geocode,
)
from app.services.websocket_manager import ws_manager
from app.core.config import settings

router = APIRouter(prefix="/tickets", tags=["tickets"])


# ── Helper: load ticket with relations ───────────────────────────────────────

async def _get_ticket_full(db: AsyncSession, ticket_id: int) -> Ticket:
    result = await db.execute(
        select(Ticket)
        .options(
            selectinload(Ticket.department),
            selectinload(Ticket.media),
            selectinload(Ticket.events),
            selectinload(Ticket.assigned_officer),
            selectinload(Ticket._parent),   # for parent_ticket_number in schema
        )
        .where(Ticket.id == ticket_id)
    )
    t = result.scalar_one_or_none()
    if not t:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return t


def _actor_info(payload: Optional[dict]) -> tuple:
    if not payload:
        return None, None, "Anonymous"
    return int(payload["sub"]), payload.get("role"), payload.get("email", "Unknown")


# ── Auto-suggest ──────────────────────────────────────────────────────────────

@router.get("/suggest-category", response_model=AutoSuggestResponse)
async def suggest_category(text: str = Query(..., min_length=3)):
    return auto_suggest_category(text)


# ── Submit ticket ─────────────────────────────────────────────────────────────

@router.post("", response_model=TicketOut, status_code=201)
async def submit_ticket(
    background_tasks: BackgroundTasks,
    request: Request,
    # Form fields (multipart/form-data)
    title: str = Form(...),
    description: str = Form(...),
    category: Optional[str] = Form(None),
    address: Optional[str] = Form(None),
    ward: Optional[str] = Form(None),
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    gps_accuracy: Optional[float] = Form(None),
    language: str = Form("en"),
    submitter_name: Optional[str] = Form(None),
    submitter_email: Optional[str] = Form(None),
    submitter_phone: Optional[str] = Form(None),
    capture_timestamp: Optional[str] = Form(None),   # ISO string
    # Optional photo
    photo: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
):
    """
    Submit a new complaint. Auth is optional — anonymous submissions are allowed.
    If a valid JWT is present in the Authorization header it is decoded and
    used to link the ticket to the authenticated user.
    """
    # Soft-auth: extract user from Bearer token if present, without raising 401
    from app.core.security import bearer_scheme, decode_token
    auth_payload: Optional[dict] = None
    try:
        creds = await bearer_scheme(request)
        if creds and creds.credentials:
            auth_payload = decode_token(creds.credentials)
    except Exception:
        pass  # anonymous submission — this is expected

    submitter_id = int(auth_payload["sub"]) if auth_payload else None

    # Reverse geocode address if not provided
    if not address and latitude and longitude:
        address = await reverse_geocode(latitude, longitude)

    ticket_number = generate_ticket_number()

    ticket = Ticket(
        ticket_number=ticket_number,
        submitter_id=submitter_id,
        submitter_name=submitter_name,
        submitter_email=submitter_email,
        submitter_phone=submitter_phone,
        title=title.strip(),
        description=description.strip(),
        category=category,
        address=address,
        ward=ward,
        latitude=latitude,
        longitude=longitude,
        gps_accuracy=gps_accuracy,
        language=language,
        status=TicketStatus.submitted,
    )
    db.add(ticket)
    await db.flush()   # get ticket.id

    # ── Process photo ──────────────────────────────────────────────────
    gps_spoof_flagged = False
    if photo:
        image_bytes = await photo.read()
        # Validate size
        if len(image_bytes) > settings.MAX_FILE_SIZE_MB * 1024 * 1024:
            raise HTTPException(status_code=413, detail="File too large")
        if photo.content_type not in settings.ALLOWED_IMAGE_TYPES:
            raise HTTPException(status_code=415, detail="Unsupported image type")

        capture_ts = None
        if capture_timestamp:
            try:
                capture_ts = datetime.fromisoformat(capture_timestamp.replace("Z", "+00:00"))
            except ValueError:
                capture_ts = datetime.now(timezone.utc)
        else:
            capture_ts = datetime.now(timezone.utc)

        # GPS validation
        gps_valid = True
        gps_error = None
        exif_lat = exif_lng = None
        if latitude and longitude and gps_accuracy is not None:
            gps_result = validate_gps_capture(
                latitude, longitude, gps_accuracy, capture_ts, image_bytes
            )
            gps_valid = gps_result["valid"]
            gps_spoof_flagged = gps_result["spoof_flagged"]
            exif_lat = gps_result.get("exif_lat")
            exif_lng = gps_result.get("exif_lng")
            if not gps_valid:
                raise HTTPException(status_code=422, detail=gps_result["error"])

        # Burn watermark
        watermarked = burn_watermark(
            image_bytes,
            lat=latitude or 0.0,
            lng=longitude or 0.0,
            address=address or "",
            dt=capture_ts,
            ticket_id=ticket_number,
        )
        file_path = save_upload(watermarked, ticket_number, "before")

        media = TicketMedia(
            ticket_id=ticket.id,
            media_type=MediaType.before_photo,
            file_path=file_path,
            original_filename=photo.filename,
            mime_type=photo.content_type,
            file_size=len(image_bytes),
            capture_lat=latitude,
            capture_lng=longitude,
            capture_accuracy=gps_accuracy,
            capture_timestamp=capture_ts,
            exif_lat=exif_lat,
            exif_lng=exif_lng,
            gps_verified=gps_valid,
            gps_spoof_flagged=gps_spoof_flagged,
        )
        db.add(media)

    # ── Log initial event ──────────────────────────────────────────────
    ip = request.client.host if request.client else None
    await log_event(
        db, ticket_id=ticket.id, action="submitted",
        actor_id=submitter_id, actor_role=auth_payload.get("role") if auth_payload else "citizen",
        actor_name=submitter_name or (auth_payload.get("email") if auth_payload else "Anonymous"),
        new_value=TicketStatus.submitted.value, ip_address=ip,
    )

    # ── Flush to get IDs, then commit so background task can read the row ──
    await db.flush()   # get ticket.id + media.id
    await db.commit()  # durably write before background task starts

    # ── Background: AI classification + duplicate detection ────────────
    background_tasks.add_task(
        _run_ai_pipeline, ticket.id, title, description, language,
        latitude, longitude, ward, category,
    )

    # Re-fetch with relations for the response (new session context post-commit)
    return await _get_ticket_full(db, ticket.id)


async def _run_ai_pipeline(
    ticket_id: int,
    title: str,
    description: str,
    language: str,
    latitude: Optional[float],
    longitude: Optional[float],
    ward: Optional[str],
    category: Optional[str],
):
    """
    Background task running after ticket submission:
      1. AI classification (LLM or rule-based fallback)
      2. Auto-route to department + compute SLA deadline
      3. Text embedding for future duplicate matching
      4. Duplicate detection (geo + text similarity)
      5. WebSocket push to tracking clients
    """
    from app.db.session import AsyncSessionLocal
    import logging as _logging
    _logger = _logging.getLogger(__name__)

    async with AsyncSessionLocal() as db:
        ticket = await db.get(Ticket, ticket_id)
        if not ticket:
            return

        # 1. AI classification
        try:
            ai_result = await classify_complaint(title, description, language)
            ticket.ai_classification = ai_result
            ticket.category = ai_result.get("category") or category
            ticket.ai_sentiment = ai_result.get("sentiment")
            ticket.ai_reasoning = ai_result.get("reasoning")

            priority_str = ai_result.get("priority", "Medium")
            # Clamp to valid Priority enum values
            if priority_str not in ("Critical", "High", "Medium", "Low"):
                priority_str = "Medium"
            ticket.priority = Priority(priority_str)
            ticket.urgency_score = ai_result.get("urgency_score", 50)

            # Route to department — exact name first, then keyword fallback
            dept_name = ai_result.get("department", "General Administration")
            # 1. Try exact match first
            dept_result = await db.execute(
                select(Department).where(Department.name.ilike(dept_name))
            )
            dept = dept_result.scalars().first()
            # 2. Fall back to first keyword match
            if not dept:
                keywords = [w for w in dept_name.split() if len(w) > 3 and w.upper() not in ("BBMP", "BWSSB")]
                for kw in keywords:
                    kw_result = await db.execute(
                        select(Department).where(Department.name.ilike(f"%{kw}%")).limit(1)
                    )
                    dept = kw_result.scalars().first()
                    if dept:
                        break
            if dept:
                ticket.department_id = dept.id
                ticket.sla_deadline = compute_sla_deadline(priority_str, dept.sla_hours)
            else:
                ticket.sla_deadline = compute_sla_deadline(priority_str)

            await db.flush()
            await db.execute(
                update(Ticket)
                .where(
                    Ticket.id == ticket_id,
                    Ticket.status == TicketStatus.submitted,
                    Ticket.assigned_officer_id.is_(None),
                )
                .values(status=TicketStatus.triaged)
            )
            await db.refresh(ticket, attribute_names=["status", "assigned_officer_id"])

            await log_event(
                db,
                ticket_id=ticket_id,
                action="ai_classified",
                actor_role="system",
                new_value=json.dumps({
                    "category": ticket.category,
                    "priority": priority_str,
                    "urgency_score": ticket.urgency_score,
                    "department": dept_name,
                }),
                metadata={
                    "ai_full_response": ai_result,
                    "safety_risk": ai_result.get("safety_risk", False),
                    "location_sensitive": ai_result.get("location_sensitive", False),
                },
            )

        except Exception as exc:
            _logger.error(f"AI classification pipeline error for ticket {ticket_id}: {exc}")
            # Leave ticket in Submitted state if classification fails

        # 2. Text embedding (for duplicate detection + future similarity search)
        text = f"{title} {description}"
        embedding = encode_text(text)
        if embedding:
            ticket.text_embedding = json.dumps(embedding)

        await db.flush()

        # 3. Duplicate detection
        # Use GPS if available; fall back to ward-based matching
        ticket.latitude = latitude
        ticket.longitude = longitude
        ticket.ward = ticket.ward or ward

        if ticket.category and (latitude or ward):
            try:
                duplicates = await find_duplicates(db, ticket, embedding)
                if duplicates:
                    parent, score = duplicates[0]
                    await link_duplicate(
                        db, ticket, parent,
                        similarity_score=score,
                        text_similarity=score,
                    )
                    # The duplicate stays in its current workflow state; the UI
                    # uses parent_ticket_id to display the duplicate banner.
                    await log_event(
                        db,
                        ticket_id=ticket_id,
                        action="marked_duplicate",
                        actor_role="system",
                        new_value=f"Linked as duplicate of #{parent.ticket_number}",
                        metadata={
                            "parent_id": parent.id,
                            "parent_ticket_number": parent.ticket_number,
                            "similarity_score": round(score, 4),
                        },
                    )
                    # Also log on parent so its timeline shows the new reporter
                    await log_event(
                        db,
                        ticket_id=parent.id,
                        action="duplicate_linked",
                        actor_role="system",
                        new_value=f"New duplicate: #{ticket.ticket_number} (similarity {score:.2f})",
                        metadata={"child_id": ticket_id, "similarity_score": round(score, 4)},
                    )
            except Exception as exc:
                _logger.error(f"Duplicate detection error for ticket {ticket_id}: {exc}")

        await db.commit()

        # 4. Push WS notifications
        ws_payload = {
            "type": "ticket_triaged",
            "ticket_id": ticket_id,
            "status": ticket.status.value,
            "priority": ticket.priority.value if ticket.priority else None,
            "urgency_score": ticket.urgency_score,
            "category": ticket.category,
            "department_id": ticket.department_id,
            "is_duplicate": ticket.parent_ticket_id is not None,
        }
        await ws_manager.broadcast_ticket(ticket_id, ws_payload)
        await ws_manager.broadcast_admin(ws_payload)


# ── List tickets ──────────────────────────────────────────────────────────────

@router.get("", response_model=List[TicketListOut])
async def list_tickets(
    status: Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    department_id: Optional[int] = Query(None),
    ward: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    sla_breached: Optional[bool] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    stmt = select(Ticket).options(selectinload(Ticket.department))

    filters = []
    if payload.get("role") != UserRole.admin.value:
        try:
            officer_id = int(payload["sub"])
        except (KeyError, TypeError, ValueError) as exc:
            raise HTTPException(status_code=401, detail="Invalid user identity") from exc
        filters.append(Ticket.assigned_officer_id == officer_id)

    if status:
        filters.append(Ticket.status == status)
    if priority:
        filters.append(Ticket.priority == priority)
    if department_id:
        filters.append(Ticket.department_id == department_id)
    if ward:
        filters.append(Ticket.ward.ilike(f"%{ward}%"))
    if category:
        filters.append(Ticket.category.ilike(f"%{category}%"))
    if sla_breached is not None:
        filters.append(Ticket.sla_breached == sla_breached)
    if search:
        filters.append(
            or_(
                Ticket.title.ilike(f"%{search}%"),
                Ticket.ticket_number.ilike(f"%{search}%"),
                Ticket.description.ilike(f"%{search}%"),
            )
        )

    if filters:
        stmt = stmt.where(and_(*filters))
    stmt = stmt.order_by(Ticket.urgency_score.desc().nullslast(), Ticket.created_at.desc())
    stmt = stmt.offset(skip).limit(limit)

    result = await db.execute(stmt)
    return result.scalars().all()


# ── Get single ticket ─────────────────────────────────────────────────────────

@router.get("/{ticket_id}", response_model=TicketOut)
async def get_ticket(
    ticket_id: int,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    return await _get_ticket_full(db, ticket_id)


# ── Public tracking (no auth) ─────────────────────────────────────────────────

@router.get("/track/{ticket_number}", response_model=PublicTicketStatus)
async def track_ticket(ticket_number: str, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Ticket)
        .options(selectinload(Ticket.events))
        .where(Ticket.ticket_number == ticket_number)
    )
    ticket = result.scalar_one_or_none()
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


# ── Update status ─────────────────────────────────────────────────────────────

@router.patch("/{ticket_id}/status", response_model=TicketOut)
async def update_status(
    ticket_id: int,
    body: TicketStatusUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    ticket = await _get_ticket_full(db, ticket_id)
    old_status = ticket.status.value
    ticket.status = TicketStatus(body.status)

    if body.status == TicketStatus.resolved.value:
        ticket.resolved_at = datetime.now(timezone.utc)
    if body.status == TicketStatus.closed.value:
        ticket.closed_at = datetime.now(timezone.utc)

    actor_id, actor_role, actor_name = _actor_info(payload)
    await log_event(
        db, ticket_id=ticket_id, action="status_changed",
        actor_id=actor_id, actor_role=actor_role, actor_name=actor_name,
        old_value=old_status, new_value=body.status,
        metadata={"note": body.note},
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()

    await ws_manager.broadcast_ticket(ticket_id, {
        "type": "status_changed",
        "ticket_id": ticket_id,
        "old_status": old_status,
        "new_status": body.status,
    })
    return await _get_ticket_full(db, ticket_id)


# ── Officer work log ──────────────────────────────────────────────────────────

@router.post("/{ticket_id}/work-log", response_model=EventOut, status_code=201)
async def add_work_log(
    ticket_id: int,
    body: TicketWorkLog,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    """
    Officer adds a timestamped solving-step entry to a ticket.
    Does NOT change ticket status — purely a progress note.
    Logged in the hash chain so it is immutable and auditable.
    """
    # Verify ticket exists
    ticket = await db.get(Ticket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    actor_id, actor_role, actor_name = _actor_info(payload)
    event = await log_event(
        db,
        ticket_id=ticket_id,
        action="work_log_entry",
        actor_id=actor_id,
        actor_role=actor_role,
        actor_name=actor_name,
        new_value=body.step,
        metadata={
            "step": body.step,
            "note": body.note,
            "completion_pct": body.completion_pct,
        },
        ip_address=request.client.host if request.client else None,
    )

    # Broadcast to WebSocket clients watching this ticket
    await ws_manager.broadcast_ticket(ticket_id, {
        "type": "work_log_entry",
        "ticket_id": ticket_id,
        "step": body.step,
        "note": body.note,
        "completion_pct": body.completion_pct,
        "actor_name": actor_name,
    })

    await db.flush()
    return event


# ── Assign officer ────────────────────────────────────────────────────────────

@router.patch("/{ticket_id}/assign", response_model=TicketOut)
async def assign_officer(
    ticket_id: int,
    body: TicketAssign,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    ticket = await _get_ticket_full(db, ticket_id)
    officer = await db.get(User, body.officer_id)
    if not officer or officer.role.value not in ("officer", "admin"):
        raise HTTPException(status_code=404, detail="Officer not found")

    old_officer_id = ticket.assigned_officer_id
    ticket.assigned_officer_id = body.officer_id
    if ticket.status in (TicketStatus.submitted, TicketStatus.triaged, TicketStatus.reopened):
        ticket.status = TicketStatus.assigned

    actor_id, actor_role, actor_name = _actor_info(payload)
    await log_event(
        db, ticket_id=ticket_id, action="officer_assigned",
        actor_id=actor_id, actor_role=actor_role, actor_name=actor_name,
        old_value=str(old_officer_id), new_value=str(body.officer_id),
        metadata={"note": body.note},
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()

    await ws_manager.broadcast_ticket(ticket_id, {
        "type": "officer_assigned",
        "ticket_id": ticket_id,
        "officer_id": body.officer_id,
        "officer_name": officer.full_name,
    })
    await ws_manager.broadcast_officer(body.officer_id, {
        "type": "new_assignment",
        "ticket_id": ticket_id,
        "ticket_number": ticket.ticket_number,
        "priority": ticket.priority.value if ticket.priority else None,
    })
    return await _get_ticket_full(db, ticket_id)


# ── AI Override (admin logs every override) ───────────────────────────────────

@router.patch("/{ticket_id}/override", response_model=TicketOut)
async def ai_override(
    ticket_id: int,
    body: TicketAIOverride,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_admin),
):
    ticket = await _get_ticket_full(db, ticket_id)
    changes = {}

    if body.category and body.category != ticket.category:
        changes["category"] = (ticket.category, body.category)
        ticket.category = body.category

    if body.priority and body.priority != (ticket.priority.value if ticket.priority else None):
        changes["priority"] = (ticket.priority.value if ticket.priority else None, body.priority)
        ticket.priority = Priority(body.priority)

    if body.department_id and body.department_id != ticket.department_id:
        changes["department_id"] = (ticket.department_id, body.department_id)
        ticket.department_id = body.department_id

    ticket.ai_override = True

    actor_id, actor_role, actor_name = _actor_info(payload)
    await log_event(
        db, ticket_id=ticket_id, action="ai_overridden",
        actor_id=actor_id, actor_role=actor_role, actor_name=actor_name,
        old_value=json.dumps({k: v[0] for k, v in changes.items()}),
        new_value=json.dumps({k: v[1] for k, v in changes.items()}),
        metadata={"reason": body.reason},
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()
    return await _get_ticket_full(db, ticket_id)


# ── Upload resolution (after) photo ──────────────────────────────────────────

@router.post("/{ticket_id}/resolve", response_model=TicketOut)
async def upload_resolution_photo(
    ticket_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    after_photo: UploadFile = File(...),
    capture_lat: float = Form(...),
    capture_lng: float = Form(...),
    capture_accuracy: float = Form(...),
    capture_timestamp: str = Form(...),
    resolution_note: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    ticket = await _get_ticket_full(db, ticket_id)

    # Validate GPS proximity to original complaint
    if ticket.latitude and ticket.longitude:
        from app.services.geo_service import haversine_m
        dist = haversine_m(capture_lat, capture_lng, ticket.latitude, ticket.longitude)
        if dist > settings.RESOLUTION_PHOTO_MAX_DISTANCE_METERS:
            raise HTTPException(
                status_code=422,
                detail=f"After-photo taken {dist:.0f}m from original site (max {settings.RESOLUTION_PHOTO_MAX_DISTANCE_METERS}m)",
            )

    image_bytes = await after_photo.read()
    capture_ts = datetime.fromisoformat(capture_timestamp.replace("Z", "+00:00"))

    # Validate GPS
    gps_result = validate_gps_capture(capture_lat, capture_lng, capture_accuracy, capture_ts, image_bytes)
    if not gps_result["valid"]:
        raise HTTPException(status_code=422, detail=gps_result["error"])

    # Watermark
    watermarked = burn_watermark(
        image_bytes, lat=capture_lat, lng=capture_lng,
        address=ticket.address or "", dt=capture_ts,
        ticket_id=f"{ticket.ticket_number}-AFTER",
    )
    file_path = save_upload(watermarked, ticket.ticket_number, "after")

    media = TicketMedia(
        ticket_id=ticket.id,
        media_type=MediaType.after_photo,
        file_path=file_path,
        mime_type=after_photo.content_type,
        file_size=len(image_bytes),
        capture_lat=capture_lat,
        capture_lng=capture_lng,
        capture_accuracy=capture_accuracy,
        capture_timestamp=capture_ts,
        gps_verified=True,
    )
    db.add(media)

    ticket.resolution_note = resolution_note
    actor_id, actor_role, actor_name = _actor_info(payload)

    await log_event(
        db, ticket_id=ticket_id, action="resolution_photo_uploaded",
        actor_id=actor_id, actor_role=actor_role, actor_name=actor_name,
        new_value="after_photo uploaded",
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()

    # Background: AI vision verification
    before_media = next((m for m in ticket.media if m.media_type == MediaType.before_photo), None)
    if before_media:
        before_path = str(settings.UPLOAD_DIR + "/" + before_media.file_path)
        after_path = str(settings.UPLOAD_DIR + "/" + file_path)
        background_tasks.add_task(
            _run_resolution_verification, ticket.id, before_path, after_path,
            ticket.category or "Other",
        )

    return await _get_ticket_full(db, ticket_id)


async def _run_resolution_verification(ticket_id: int, before_path: str, after_path: str, category: str):
    from app.db.session import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        ticket = await db.get(Ticket, ticket_id)
        if not ticket:
            return

        result = await verify_resolution(before_path, after_path, category)
        ticket.ai_classification = {**(ticket.ai_classification or {}), "resolution_check": result}
        ticket.resolution_confidence = result.get("confidence", 0.0)

        HIGH_CONFIDENCE = 0.75
        if result.get("issue_resolved") and result.get("confidence", 0) >= HIGH_CONFIDENCE:
            ticket.status = TicketStatus.resolved
            ticket.resolved_at = datetime.now(timezone.utc)
            ticket.resolution_verified = True
        else:
            # Flag for manual review
            ticket.resolution_verified = False

        await log_event(
            db, ticket_id=ticket_id, action="ai_resolution_verified",
            actor_role="system",
            new_value="resolved" if ticket.resolution_verified else "needs_review",
            metadata={"vision_result": result},
        )
        await db.commit()
        await ws_manager.broadcast_ticket(ticket_id, {
            "type": "resolution_verified",
            "ticket_id": ticket_id,
            "issue_resolved": result.get("issue_resolved"),
            "confidence": result.get("confidence"),
        })


# ── Citizen confirm/reject resolution ────────────────────────────────────────

@router.post("/{ticket_id}/citizen-verify")
async def citizen_verify(
    ticket_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    body = await request.json()
    accepted = body.get("accepted", True)

    ticket = await _get_ticket_full(db, ticket_id)
    ticket.citizen_verified = accepted

    if accepted:
        ticket.status = TicketStatus.closed
        ticket.closed_at = datetime.now(timezone.utc)
    else:
        # Reopen
        ticket.status = TicketStatus.reopened

    await log_event(
        db, ticket_id=ticket_id, action="citizen_verified" if accepted else "citizen_rejected",
        actor_role="citizen",
        new_value="closed" if accepted else "reopened",
        metadata={"reason": body.get("reason")},
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()

    await ws_manager.broadcast_ticket(ticket_id, {
        "type": "citizen_verified",
        "ticket_id": ticket_id,
        "accepted": accepted,
        "new_status": ticket.status.value,
    })
    return {"message": "Resolution verification recorded", "status": ticket.status.value}


# ── Duplicate merge / unmerge (admin) ─────────────────────────────────────────

@router.post("/{ticket_id}/merge/{parent_id}", response_model=TicketOut)
async def manual_merge(
    ticket_id: int,
    parent_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_admin),
):
    child = await _get_ticket_full(db, ticket_id)
    parent = await db.get(Ticket, parent_id)
    if not parent:
        raise HTTPException(status_code=404, detail="Parent ticket not found")

    actor_id, actor_role, actor_name = _actor_info(payload)
    await link_duplicate(db, child, parent, 1.0, created_by_id=actor_id)
    await log_event(
        db, ticket_id=ticket_id, action="manually_merged",
        actor_id=actor_id, actor_role=actor_role, actor_name=actor_name,
        new_value=f"Merged into #{parent.ticket_number}",
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()
    return await _get_ticket_full(db, ticket_id)


@router.delete("/{ticket_id}/merge", response_model=TicketOut)
async def manual_unmerge(
    ticket_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_admin),
):
    ticket = await _get_ticket_full(db, ticket_id)
    old_parent = ticket.parent_ticket_id
    ticket.parent_ticket_id = None

    # Decrement parent counter
    if old_parent:
        parent = await db.get(Ticket, old_parent)
        if parent and parent.affected_citizens_count > 1:
            parent.affected_citizens_count -= 1
            db.add(parent)

    actor_id, actor_role, actor_name = _actor_info(payload)
    await log_event(
        db, ticket_id=ticket_id, action="manually_unmerged",
        actor_id=actor_id, actor_role=actor_role, actor_name=actor_name,
        old_value=str(old_parent), new_value=None,
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()
    return await _get_ticket_full(db, ticket_id)


# ── Audit chain verify ────────────────────────────────────────────────────────

@router.get("/{ticket_id}/audit", response_model=AuditVerifyOut)
async def get_audit(
    ticket_id: int,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    result = await verify_chain(db, ticket_id)
    return AuditVerifyOut(ticket_id=ticket_id, **result)


# ── Get media for ticket ──────────────────────────────────────────────────────

@router.get("/{ticket_id}/media", response_model=List[MediaOut])
async def get_media(
    ticket_id: int,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(TicketMedia).where(TicketMedia.ticket_id == ticket_id)
    )
    return result.scalars().all()


# ── Get events for ticket (public — used by citizen tracking) ─────────────────

@router.get("/{ticket_id}/events", response_model=List[EventOut])
async def get_events(
    ticket_id: int,
    db: AsyncSession = Depends(get_db),
):
    """
    Return all audit events for a ticket.
    No auth required — citizen tracking uses this.
    actor_role and IP are sanitised before returning to public callers.
    """
    result = await db.execute(
        select(TicketEvent)
        .where(TicketEvent.ticket_id == ticket_id)
        .order_by(TicketEvent.created_at.asc())
    )
    events = result.scalars().all()
    if not events:
        # Verify ticket exists
        t = await db.get(Ticket, ticket_id)
        if not t:
            raise HTTPException(status_code=404, detail="Ticket not found")
    return events


# ── SLA breach scanner (run periodically or on demand) ───────────────────────

@router.post("/admin/check-sla", tags=["admin"])
async def check_sla_breaches(
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    """
    Flag all open tickets whose SLA deadline has passed.
    Safe to call repeatedly — idempotent.
    """
    now = datetime.now(timezone.utc)
    open_statuses = [
        TicketStatus.submitted, TicketStatus.triaged,
        TicketStatus.assigned, TicketStatus.in_progress,
        TicketStatus.reopened,
    ]
    result = await db.execute(
        select(Ticket).where(
            and_(
                Ticket.sla_deadline <= now,
                Ticket.sla_breached == False,
                Ticket.status.in_(open_statuses),
            )
        )
    )
    breached = result.scalars().all()
    for t in breached:
        t.sla_breached = True
        db.add(t)
        await log_event(
            db, ticket_id=t.id, action="sla_breached",
            actor_role="system",
            new_value=f"SLA deadline {t.sla_deadline} passed",
        )

    await db.flush()
    return {"breached_count": len(breached)}


# ── Reclassify ticket (admin force re-run) ────────────────────────────────────

@router.post("/{ticket_id}/reclassify", response_model=TicketOut)
async def reclassify_ticket(
    ticket_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_admin),
):
    """
    Force re-run of AI classification on an existing ticket.
    Useful after overrides or when the original classification was wrong.
    Every reclassification is logged in the audit trail.
    """
    ticket = await _get_ticket_full(db, ticket_id)
    actor_id, actor_role, actor_name = _actor_info(payload)

    await log_event(
        db,
        ticket_id=ticket_id,
        action="reclassify_requested",
        actor_id=actor_id,
        actor_role=actor_role,
        actor_name=actor_name,
        old_value=json.dumps({"category": ticket.category, "priority": ticket.priority.value if ticket.priority else None}),
        ip_address=request.client.host if request.client else None,
    )
    await db.flush()

    background_tasks.add_task(
        _run_ai_pipeline,
        ticket.id, ticket.title, ticket.description,
        ticket.language or "en",
        ticket.latitude, ticket.longitude, ticket.ward, None,
    )
    return await _get_ticket_full(db, ticket_id)


# ── List duplicate siblings for a ticket ─────────────────────────────────────

@router.get("/{ticket_id}/duplicates")
async def list_duplicates(
    ticket_id: int,
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    """Return all tickets in the same duplicate cluster (children + parent)."""
    from app.services.duplicate_service import get_duplicate_siblings
    # Verify ticket exists
    ticket = await db.get(Ticket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    siblings = await get_duplicate_siblings(db, ticket_id)
    return {
        "ticket_id": ticket_id,
        "parent_ticket_id": ticket.parent_ticket_id,
        "affected_citizens_count": ticket.affected_citizens_count,
        "siblings": siblings,
    }
