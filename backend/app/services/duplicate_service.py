"""
Duplicate complaint detection.

Algorithm:
  1. Candidate filter: same category + within 100m radius (haversine) + last 30 days
     If no GPS: same category + same ward (fallback)
  2. Text similarity: cosine(sentence-transformer embeddings) OR Jaccard fallback
  3. Combined score: text_sim (image_sim adds 0.3 weight when available)
  4. If score > threshold:
       - Set parent_ticket_id on the new ticket
       - Create TicketLink record
       - Increment parent's affected_citizens_count
       - Push WS notification
       NOTE: Ticket stays in Submitted/Triaged state — it is NOT closed.
            The UI shows a "duplicate of #XYZ" banner instead.
"""
import json
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Tuple

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.models.models import Ticket, TicketLink
from app.core.config import settings
from app.services.geo_service import haversine_m

logger = logging.getLogger(__name__)

# Lazy-loaded embedding model (loaded once per process)
_embedder = None


def _get_embedder():
    global _embedder
    if _embedder is None:
        try:
            from sentence_transformers import SentenceTransformer
            _embedder = SentenceTransformer("all-MiniLM-L6-v2")
            logger.info("Sentence-transformer model loaded (all-MiniLM-L6-v2)")
        except Exception as exc:
            logger.warning(f"sentence-transformers unavailable: {exc}. Using Jaccard fallback.")
            _embedder = None
    return _embedder


def _cosine_similarity(a: List[float], b: List[float]) -> float:
    """Compute cosine similarity between two float vectors."""
    if len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    mag_a = math.sqrt(sum(x ** 2 for x in a))
    mag_b = math.sqrt(sum(x ** 2 for x in b))
    if mag_a == 0 or mag_b == 0:
        return 0.0
    return dot / (mag_a * mag_b)


def encode_text(text: str) -> Optional[List[float]]:
    """
    Encode text to a normalised embedding vector.
    Returns None when sentence-transformers is unavailable.
    """
    model = _get_embedder()
    if model is None:
        return None
    try:
        vec = model.encode(text, normalize_embeddings=True)
        return vec.tolist()
    except Exception as exc:
        logger.warning(f"Text embedding failed: {exc}")
        return None


def _jaccard_similarity(a: str, b: str) -> float:
    """
    Token-level Jaccard similarity.
    Used as a degraded-mode fallback when sentence-transformers is not available.
    """
    tokens_a = set(a.lower().split())
    tokens_b = set(b.lower().split())
    if not tokens_a or not tokens_b:
        return 0.0
    return len(tokens_a & tokens_b) / len(tokens_a | tokens_b)


def _text_similarity(
    new_embedding: Optional[List[float]],
    new_text: str,
    candidate_embedding_json: Optional[str],
    candidate_text: str,
) -> float:
    """
    Compute text similarity using embeddings when available, Jaccard otherwise.
    """
    if new_embedding and candidate_embedding_json:
        try:
            cand_vec = json.loads(candidate_embedding_json)
            return _cosine_similarity(new_embedding, cand_vec)
        except Exception:
            pass
    return _jaccard_similarity(new_text, candidate_text)


async def find_duplicates(
    session: AsyncSession,
    new_ticket: Ticket,
    text_embedding: Optional[List[float]] = None,
) -> List[Tuple[Ticket, float]]:
    """
    Find existing tickets that are likely duplicates of `new_ticket`.

    Returns list of (candidate_ticket, combined_similarity_score) sorted descending.
    Only returns tickets above DUPLICATE_TEXT_THRESHOLD.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.DUPLICATE_DAYS_WINDOW)

    # Build base query: same category, not a duplicate itself, within time window
    base_filters = [
        Ticket.id != new_ticket.id,
        Ticket.category == new_ticket.category,
        Ticket.created_at >= cutoff,
        Ticket.parent_ticket_id.is_(None),   # compare against parent tickets only
    ]

    # Geo-based candidate filter (prefer) or ward-based fallback
    has_gps = new_ticket.latitude is not None and new_ticket.longitude is not None
    has_ward = bool(new_ticket.ward)

    if not has_gps and not has_ward:
        # No location context — can't reliably detect duplicates
        return []

    result = await session.execute(select(Ticket).where(and_(*base_filters)))
    candidates = result.scalars().all()

    if not candidates:
        return []

    # Filter to nearby candidates
    nearby: List[Ticket] = []
    for c in candidates:
        if has_gps and c.latitude is not None and c.longitude is not None:
            dist = haversine_m(
                new_ticket.latitude, new_ticket.longitude,
                c.latitude, c.longitude
            )
            if dist <= settings.DUPLICATE_RADIUS_METERS:
                nearby.append(c)
        elif has_ward and c.ward and c.ward.lower() == (new_ticket.ward or "").lower():
            # Ward-based fallback: include all same-ward candidates
            nearby.append(c)

    if not nearby:
        return []

    new_text = f"{new_ticket.title or ''} {new_ticket.description or ''}".strip()
    matches: List[Tuple[Ticket, float]] = []

    for candidate in nearby:
        cand_text = f"{candidate.title or ''} {candidate.description or ''}".strip()
        score = _text_similarity(
            text_embedding, new_text,
            candidate.text_embedding, cand_text,
        )
        if score >= settings.DUPLICATE_TEXT_THRESHOLD:
            matches.append((candidate, score))

    matches.sort(key=lambda x: x[1], reverse=True)
    return matches


async def link_duplicate(
    session: AsyncSession,
    child: Ticket,
    parent: Ticket,
    similarity_score: float,
    text_similarity: float = 0.0,
    image_similarity: float = 0.0,
    created_by_id: Optional[int] = None,
) -> TicketLink:
    """
    Mark `child` as a duplicate of `parent`.

    - Sets child.parent_ticket_id (child remains in its current status — NOT closed)
    - Creates a TicketLink record
    - Increments parent.affected_citizens_count

    The child ticket intentionally keeps its status so officers still see it.
    The UI shows a "duplicate of #XYZ" banner based on parent_ticket_id.
    """
    child.parent_ticket_id = parent.id
    parent.affected_citizens_count = (parent.affected_citizens_count or 1) + 1
    session.add(child)
    session.add(parent)

    # Avoid creating duplicate links (e.g. if re-run)
    existing = await session.execute(
        select(TicketLink).where(
            and_(
                TicketLink.source_ticket_id == child.id,
                TicketLink.target_ticket_id == parent.id,
            )
        )
    )
    if existing.scalar_one_or_none():
        # Already linked — just update the count
        await session.flush()
        return existing.scalar_one_or_none()  # type: ignore[return-value]

    link = TicketLink(
        source_ticket_id=child.id,
        target_ticket_id=parent.id,
        link_type="duplicate",
        similarity_score=similarity_score,
        text_similarity=text_similarity or similarity_score,
        image_similarity=image_similarity,
        created_by_id=created_by_id,
    )
    session.add(link)
    await session.flush()
    return link


async def get_duplicate_siblings(
    session: AsyncSession,
    ticket_id: int,
) -> List[dict]:
    """
    Return all tickets linked to this ticket (either as parent or child).
    Used by the UI to show the duplicate cluster.
    """
    # Tickets that are children of this one
    children_result = await session.execute(
        select(Ticket.id, Ticket.ticket_number, Ticket.title, Ticket.created_at,
               Ticket.status, Ticket.priority)
        .where(Ticket.parent_ticket_id == ticket_id)
    )
    children = children_result.fetchall()

    # Links where this ticket is the source (points to a parent)
    links_out = await session.execute(
        select(TicketLink).where(TicketLink.source_ticket_id == ticket_id)
    )

    result = []
    for row in children:
        result.append({
            "id": row.id,
            "ticket_number": row.ticket_number,
            "title": row.title,
            "relationship": "child",
            "similarity_score": None,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        })
    for link in links_out.scalars():
        parent = await session.get(Ticket, link.target_ticket_id)
        if parent:
            result.append({
                "id": parent.id,
                "ticket_number": parent.ticket_number,
                "title": parent.title,
                "relationship": "parent",
                "similarity_score": link.similarity_score,
                "created_at": parent.created_at.isoformat() if parent.created_at else None,
            })
    return result
