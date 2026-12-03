# models package — re-export for convenience
from app.models.models import (
    User, UserRole,
    Department,
    Ticket, TicketStatus, Priority,
    TicketMedia, MediaType,
    TicketLink, LinkType,
    TicketEvent,
    HotspotPrediction,
)

__all__ = [
    "User", "UserRole",
    "Department",
    "Ticket", "TicketStatus", "Priority",
    "TicketMedia", "MediaType",
    "TicketLink", "LinkType",
    "TicketEvent",
    "HotspotPrediction",
]
