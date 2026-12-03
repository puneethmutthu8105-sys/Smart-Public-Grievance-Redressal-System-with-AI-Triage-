"""
Admin dashboard routes:
  - KPI metrics
  - Category statistics
  - Department performance
  - Map data (all ticket locations)
  - Hotspot / prediction data
"""
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_, case

from app.db.session import get_db
from app.models.models import Ticket, Department, TicketStatus, HotspotPrediction
from app.schemas.schemas import DashboardKPI, CategoryStat, DepartmentPerf, HotspotOut, TicketListOut
from app.core.security import require_officer, require_admin
from sqlalchemy.orm import selectinload

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


# ── KPIs ──────────────────────────────────────────────────────────────────────

@router.get("/kpi", response_model=DashboardKPI)
async def get_kpi(
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    open_statuses = [TicketStatus.submitted, TicketStatus.triaged,
                     TicketStatus.assigned, TicketStatus.in_progress, TicketStatus.reopened]

    total_open = await db.scalar(
        select(func.count(Ticket.id)).where(Ticket.status.in_(open_statuses))
    )
    total_resolved = await db.scalar(
        select(func.count(Ticket.id)).where(
            Ticket.status.in_([TicketStatus.resolved, TicketStatus.closed, TicketStatus.verified])
        )
    )
    total_sla_breached = await db.scalar(
        select(func.count(Ticket.id)).where(Ticket.sla_breached == True)
    )
    critical_open = await db.scalar(
        select(func.count(Ticket.id)).where(
            and_(Ticket.status.in_(open_statuses), Ticket.priority == "Critical")
        )
    )
    todays_submissions = await db.scalar(
        select(func.count(Ticket.id)).where(Ticket.created_at >= today_start)
    )

    # Average resolution time (hours)
    avg_hours = None
    rows = await db.execute(
        select(Ticket.created_at, Ticket.resolved_at)
        .where(Ticket.resolved_at != None)
        .limit(1000)
    )
    resolved_pairs = rows.fetchall()
    if resolved_pairs:
        total_hours = sum(
            (r.resolved_at - r.created_at).total_seconds() / 3600
            for r in resolved_pairs
            if r.resolved_at and r.created_at
        )
        avg_hours = round(total_hours / len(resolved_pairs), 1)

    return DashboardKPI(
        total_open=total_open or 0,
        total_resolved=total_resolved or 0,
        total_sla_breached=total_sla_breached or 0,
        avg_resolution_hours=avg_hours,
        critical_open=critical_open or 0,
        todays_submissions=todays_submissions or 0,
    )


# ── Category split ────────────────────────────────────────────────────────────

@router.get("/category-stats", response_model=List[CategoryStat])
async def category_stats(
    days: int = Query(30, ge=1, le=365),
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    result = await db.execute(
        select(Ticket.category, func.count(Ticket.id).label("count"))
        .where(and_(Ticket.created_at >= cutoff, Ticket.category != None))
        .group_by(Ticket.category)
        .order_by(func.count(Ticket.id).desc())
    )
    rows = result.fetchall()
    return [CategoryStat(category=r[0], count=r[1]) for r in rows]


# ── Resolution trend (daily count for the last N days) ───────────────────────

@router.get("/resolution-trend")
async def resolution_trend(
    days: int = Query(30, ge=7, le=90),
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    """Returns list of {date, submitted, resolved} for the last N days."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    submitted_rows = await db.execute(
        select(
            func.date(Ticket.created_at).label("day"),
            func.count(Ticket.id).label("count"),
        )
        .where(Ticket.created_at >= cutoff)
        .group_by(func.date(Ticket.created_at))
        .order_by(func.date(Ticket.created_at))
    )
    resolved_rows = await db.execute(
        select(
            func.date(Ticket.resolved_at).label("day"),
            func.count(Ticket.id).label("count"),
        )
        .where(and_(Ticket.resolved_at != None, Ticket.resolved_at >= cutoff))
        .group_by(func.date(Ticket.resolved_at))
        .order_by(func.date(Ticket.resolved_at))
    )

    submitted_map = {str(r[0]): r[1] for r in submitted_rows.fetchall()}
    resolved_map = {str(r[0]): r[1] for r in resolved_rows.fetchall()}

    # Build a continuous daily series
    dates = sorted(set(list(submitted_map.keys()) + list(resolved_map.keys())))
    return [
        {"date": d, "submitted": submitted_map.get(d, 0), "resolved": resolved_map.get(d, 0)}
        for d in dates
    ]


# ── Department performance ────────────────────────────────────────────────────

@router.get("/department-performance", response_model=List[DepartmentPerf])
async def department_performance(
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    depts = await db.execute(select(Department).where(Department.is_active == True))
    dept_list = depts.scalars().all()

    result = []
    for dept in dept_list:
        total = await db.scalar(
            select(func.count(Ticket.id)).where(Ticket.department_id == dept.id)
        ) or 0
        resolved = await db.scalar(
            select(func.count(Ticket.id)).where(
                and_(Ticket.department_id == dept.id,
                     Ticket.status.in_([TicketStatus.resolved, TicketStatus.closed]))
            )
        ) or 0
        breached = await db.scalar(
            select(func.count(Ticket.id)).where(
                and_(Ticket.department_id == dept.id, Ticket.sla_breached == True)
            )
        ) or 0

        # Avg resolution hours
        rrows = await db.execute(
            select(Ticket.created_at, Ticket.resolved_at)
            .where(and_(Ticket.department_id == dept.id, Ticket.resolved_at != None))
            .limit(500)
        )
        rpairs = rrows.fetchall()
        avg_h = None
        if rpairs:
            total_h = sum(
                (r.resolved_at - r.created_at).total_seconds() / 3600
                for r in rpairs if r.resolved_at
            )
            avg_h = round(total_h / len(rpairs), 1)

        result.append(DepartmentPerf(
            department=dept.name,
            total=total,
            resolved=resolved,
            avg_hours=avg_h,
            sla_breach_rate=round(breached / total, 3) if total else 0.0,
        ))

    return result


# ── Map data ──────────────────────────────────────────────────────────────────

@router.get("/map-data")
async def map_data(
    status: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    """Return lightweight GeoJSON-style points for all geo-tagged tickets."""
    stmt = select(
        Ticket.id, Ticket.ticket_number, Ticket.latitude, Ticket.longitude,
        Ticket.status, Ticket.priority, Ticket.category, Ticket.title,
        Ticket.urgency_score, Ticket.ward,
    ).where(and_(Ticket.latitude != None, Ticket.longitude != None))

    if status:
        stmt = stmt.where(Ticket.status == status)
    if category:
        stmt = stmt.where(Ticket.category == category)
    if priority:
        stmt = stmt.where(Ticket.priority == priority)

    result = await db.execute(stmt)
    rows = result.fetchall()

    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [r.longitude, r.latitude]},
                "properties": {
                    "id": r.id,
                    "ticket_number": r.ticket_number,
                    "status": r.status.value if r.status else None,
                    "priority": r.priority.value if r.priority else None,
                    "category": r.category,
                    "title": r.title,
                    "urgency_score": r.urgency_score,
                    "ward": r.ward,
                },
            }
            for r in rows
        ],
    }


# ── Departments list (used by AI override modal) ─────────────────────────────

@router.get("/departments")
async def list_departments(
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    """Return all active departments for dropdowns."""
    result = await db.execute(
        select(Department).where(Department.is_active == True).order_by(Department.name)
    )
    depts = result.scalars().all()
    return [{"id": d.id, "name": d.name, "code": d.code} for d in depts]


# ── Hotspots ──────────────────────────────────────────────────────────────────

@router.get("/hotspots", response_model=List[HotspotOut])
async def get_hotspots(
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_officer),
):
    result = await db.execute(
        select(HotspotPrediction)
        .order_by(HotspotPrediction.risk_score.desc())
        .limit(50)
    )
    return result.scalars().all()


@router.post("/hotspots/compute")
async def compute_hotspots(
    db: AsyncSession = Depends(get_db),
    payload: dict = Depends(require_admin),
):
    """Trigger hotspot computation (heavy — runs synchronously for now)."""
    from app.services.hotspot_service import compute_and_save_hotspots
    count = await compute_and_save_hotspots(db)
    return {"message": f"Computed {count} hotspot records"}
