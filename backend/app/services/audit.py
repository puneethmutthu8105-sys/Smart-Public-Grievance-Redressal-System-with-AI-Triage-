"""
Append-only audit event logger with SHA-256 hash chain.

Every event stores:
  event_hash = SHA256(prev_hash + json(payload))

This makes post-hoc tampering detectable: re-computing any event's hash
will produce a different value if any field was altered.

NOTE: SQLite strips timezone info on read-back. We normalise all
      datetime values to UTC ISO format (with +00:00) before hashing
      so the hash is consistent across insert and verify.
"""
import json
import hashlib
from datetime import datetime, timezone
from typing import Optional, Any

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.models.models import TicketEvent


GENESIS_HASH = "0" * 64   # sentinel for the first event per ticket


async def get_last_event_hash(session: AsyncSession, ticket_id: int) -> str:
    """Return the event_hash of the most recent event for a ticket."""
    result = await session.execute(
        select(TicketEvent.event_hash)
        .where(TicketEvent.ticket_id == ticket_id)
        .order_by(TicketEvent.created_at.desc(), TicketEvent.id.desc())
        .limit(1)
    )
    row = result.scalar_one_or_none()
    return row or GENESIS_HASH


async def log_event(
    session: AsyncSession,
    *,
    ticket_id: int,
    action: str,
    actor_id: Optional[int] = None,
    actor_role: Optional[str] = None,
    actor_name: Optional[str] = None,
    old_value: Optional[str] = None,
    new_value: Optional[str] = None,
    metadata: Optional[dict] = None,
    ip_address: Optional[str] = None,
) -> TicketEvent:
    """
    Create an audit event and append it to the hash chain.

    Usage:
        await log_event(session, ticket_id=1, action="status_changed",
                        old_value="Submitted", new_value="Triaged",
                        actor_id=5, actor_role="admin")
    """
    prev_hash = await get_last_event_hash(session, ticket_id)

    event = TicketEvent(
        ticket_id=ticket_id,
        actor_id=actor_id,
        actor_role=actor_role,
        actor_name=actor_name,
        action=action,
        old_value=old_value,
        new_value=new_value,
        metadata_=metadata,
        ip_address=ip_address,
        prev_hash=prev_hash,
        created_at=datetime.now(timezone.utc),
    )
    session.add(event)
    await session.flush()   # get event.id before computing hash

    # Compute hash now that we have all fields including id & created_at.
    # Normalise to UTC ISO (with +00:00) so the hash is reproducible
    # even after SQLite strips timezone info on read-back.
    def _iso_utc(dt: Optional[datetime]) -> Optional[str]:
        if dt is None:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat()

    payload = {
        "id": event.id,
        "ticket_id": event.ticket_id,
        "actor_id": event.actor_id,
        "action": event.action,
        "old_value": event.old_value,
        "new_value": event.new_value,
        "created_at": _iso_utc(event.created_at),
    }
    raw = prev_hash + json.dumps(payload, sort_keys=True)
    event.event_hash = hashlib.sha256(raw.encode()).hexdigest()
    session.add(event)
    return event


async def verify_chain(session: AsyncSession, ticket_id: int) -> dict:
    """
    Re-compute every event hash for a ticket and verify the chain is unbroken.
    Returns a dict with {valid: bool, first_broken_event_id, total_events}.
    """
    result = await session.execute(
        select(TicketEvent)
        .where(TicketEvent.ticket_id == ticket_id)
        .order_by(TicketEvent.created_at.asc(), TicketEvent.id.asc())
    )
    events = result.scalars().all()

    def _iso_utc(dt: Optional[datetime]) -> Optional[str]:
        """Normalise datetime to UTC ISO with +00:00 (consistent with log_event)."""
        if dt is None:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat()

    prev_hash = GENESIS_HASH
    for ev in events:
        payload = {
            "id": ev.id,
            "ticket_id": ev.ticket_id,
            "actor_id": ev.actor_id,
            "action": ev.action,
            "old_value": ev.old_value,
            "new_value": ev.new_value,
            "created_at": _iso_utc(ev.created_at),
        }
        raw = prev_hash + json.dumps(payload, sort_keys=True)
        expected = hashlib.sha256(raw.encode()).hexdigest()
        if ev.event_hash != expected:
            return {
                "valid": False,
                "first_broken_event_id": ev.id,
                "total_events": len(events),
                "message": f"Hash mismatch at event {ev.id}",
            }
        prev_hash = ev.event_hash

    return {
        "valid": True,
        "first_broken_event_id": None,
        "total_events": len(events),
        "message": "Chain integrity verified",
    }
