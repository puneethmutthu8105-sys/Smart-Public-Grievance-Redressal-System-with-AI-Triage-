"""
ORM models — complete data model for the grievance system.

Tables:
  users, departments, tickets, ticket_media,
  ticket_links, ticket_events, hotspot_predictions
"""
import enum
import hashlib
import json
from datetime import datetime, timezone
from typing import Optional, List

from sqlalchemy import (
    Boolean, Column, DateTime, Enum, Float,
    ForeignKey, Integer, String, Text, JSON, Index, UniqueConstraint,
)
from sqlalchemy.orm import relationship, Mapped

from app.db.session import Base


# ── Enumerations ─────────────────────────────────────────────────────────────

class UserRole(str, enum.Enum):
    citizen = "citizen"
    officer = "officer"
    admin = "admin"


class TicketStatus(str, enum.Enum):
    submitted = "Submitted"
    triaged = "Triaged"
    assigned = "Assigned"
    in_progress = "In Progress"
    resolved = "Resolved"
    verified = "Verified"
    closed = "Closed"
    reopened = "Reopened"


class Priority(str, enum.Enum):
    critical = "Critical"
    high = "High"
    medium = "Medium"
    low = "Low"


class MediaType(str, enum.Enum):
    before_photo = "before_photo"
    after_photo = "after_photo"
    document = "document"


class LinkType(str, enum.Enum):
    duplicate = "duplicate"
    related = "related"


# ── Users ─────────────────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    phone = Column(String(20), unique=True, nullable=True)
    full_name = Column(String(255), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(Enum(UserRole), default=UserRole.citizen, nullable=False)
    ward = Column(String(100), nullable=True)             # officer assignment
    preferred_language = Column(String(10), default="en")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
                        onupdate=lambda: datetime.now(timezone.utc))

    # Relationships
    tickets = relationship("Ticket", back_populates="submitter", foreign_keys="Ticket.submitter_id")
    assigned_tickets = relationship("Ticket", back_populates="assigned_officer",
                                    foreign_keys="Ticket.assigned_officer_id")
    events = relationship("TicketEvent", back_populates="actor")


# ── Departments ───────────────────────────────────────────────────────────────

class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), unique=True, nullable=False)
    code = Column(String(50), unique=True, nullable=False)
    sla_hours = Column(Integer, default=72)              # service level agreement
    email = Column(String(255), nullable=True)
    is_active = Column(Boolean, default=True)

    tickets = relationship("Ticket", back_populates="department")


# ── Tickets ───────────────────────────────────────────────────────────────────

class Ticket(Base):
    __tablename__ = "tickets"

    id = Column(Integer, primary_key=True, index=True)
    ticket_number = Column(String(20), unique=True, index=True, nullable=False)

    # Submitter
    submitter_id = Column(Integer, ForeignKey("users.id"), nullable=True)  # nullable = anonymous
    submitter_name = Column(String(255), nullable=True)   # for anonymous submissions
    submitter_email = Column(String(255), nullable=True)
    submitter_phone = Column(String(20), nullable=True)

    # Content
    title = Column(String(500), nullable=False)
    description = Column(Text, nullable=False)
    category = Column(String(100), nullable=True)
    language = Column(String(10), default="en")

    # Location
    address = Column(Text, nullable=True)
    ward = Column(String(100), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    gps_accuracy = Column(Float, nullable=True)

    # Status & routing
    status = Column(Enum(TicketStatus), default=TicketStatus.submitted, nullable=False)
    priority = Column(Enum(Priority), nullable=True)
    urgency_score = Column(Integer, nullable=True)         # 0-100
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    assigned_officer_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    # AI metadata (stored as JSON)
    ai_classification = Column(JSON, nullable=True)        # full LLM response
    ai_sentiment = Column(String(50), nullable=True)
    ai_reasoning = Column(Text, nullable=True)
    ai_override = Column(Boolean, default=False)           # admin overrode AI decision

    # Duplicate tracking
    parent_ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=True, index=True)
    affected_citizens_count = Column(Integer, default=1)
    text_embedding = Column(Text, nullable=True)           # JSON-encoded float list

    # Resolution verification
    resolution_note = Column(Text, nullable=True)
    resolution_verified = Column(Boolean, nullable=True)
    resolution_confidence = Column(Float, nullable=True)
    citizen_verified = Column(Boolean, nullable=True)

    # SLA
    sla_deadline = Column(DateTime(timezone=True), nullable=True)
    sla_breached = Column(Boolean, default=False)

    # Timestamps
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc),
                        onupdate=lambda: datetime.now(timezone.utc))
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    submitter = relationship("User", back_populates="tickets", foreign_keys=[submitter_id])
    assigned_officer = relationship("User", back_populates="assigned_tickets",
                                    foreign_keys=[assigned_officer_id])
    department = relationship("Department", back_populates="tickets")
    media = relationship("TicketMedia", back_populates="ticket", cascade="all, delete-orphan")
    events = relationship("TicketEvent", back_populates="ticket", cascade="all, delete-orphan",
                          order_by="TicketEvent.created_at")
    # Self-referential duplicate chain.
    # `children` = tickets whose parent_ticket_id points to this ticket.
    # We define both sides explicitly (no backref) to satisfy SQLAlchemy's
    # direction detection for same-table foreign keys.
    children = relationship(
        "Ticket",
        foreign_keys="[Ticket.parent_ticket_id]",
        primaryjoin="Ticket.parent_ticket_id == Ticket.id",
        back_populates="_parent",
    )
    _parent = relationship(
        "Ticket",
        foreign_keys="[Ticket.parent_ticket_id]",
        primaryjoin="Ticket.parent_ticket_id == Ticket.id",
        back_populates="children",
        remote_side="[Ticket.id]",
        overlaps="children",
    )
    outgoing_links = relationship("TicketLink", foreign_keys="TicketLink.source_ticket_id",
                                  back_populates="source_ticket")
    incoming_links = relationship("TicketLink", foreign_keys="TicketLink.target_ticket_id",
                                  back_populates="target_ticket")

    __table_args__ = (
        Index("ix_tickets_location", "latitude", "longitude"),
        Index("ix_tickets_status_created", "status", "created_at"),
        Index("ix_tickets_ward_category", "ward", "category"),
    )


# ── Ticket Media ──────────────────────────────────────────────────────────────

class TicketMedia(Base):
    __tablename__ = "ticket_media"

    id = Column(Integer, primary_key=True, index=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=False)
    media_type = Column(Enum(MediaType), nullable=False)
    file_path = Column(String(500), nullable=False)        # relative path under UPLOAD_DIR
    original_filename = Column(String(255), nullable=True)
    mime_type = Column(String(100), nullable=True)
    file_size = Column(Integer, nullable=True)             # bytes

    # Geo verification
    capture_lat = Column(Float, nullable=True)
    capture_lng = Column(Float, nullable=True)
    capture_accuracy = Column(Float, nullable=True)
    capture_timestamp = Column(DateTime(timezone=True), nullable=True)
    exif_lat = Column(Float, nullable=True)
    exif_lng = Column(Float, nullable=True)
    gps_verified = Column(Boolean, default=False)
    gps_spoof_flagged = Column(Boolean, default=False)

    # Vision AI result
    vision_result = Column(JSON, nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    ticket = relationship("Ticket", back_populates="media")


# ── Ticket Links (duplicates / related) ───────────────────────────────────────

class TicketLink(Base):
    __tablename__ = "ticket_links"

    id = Column(Integer, primary_key=True, index=True)
    source_ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=False)
    target_ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=False)
    link_type = Column(Enum(LinkType), default=LinkType.duplicate, nullable=False)
    similarity_score = Column(Float, nullable=True)
    text_similarity = Column(Float, nullable=True)
    image_similarity = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)  # manual merge

    source_ticket = relationship("Ticket", foreign_keys=[source_ticket_id],
                                 back_populates="outgoing_links")
    target_ticket = relationship("Ticket", foreign_keys=[target_ticket_id],
                                 back_populates="incoming_links")

    __table_args__ = (
        UniqueConstraint("source_ticket_id", "target_ticket_id", name="uq_ticket_link"),
    )


# ── Ticket Events (append-only audit log with hash chain) ─────────────────────

class TicketEvent(Base):
    __tablename__ = "ticket_events"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    ticket_id = Column(Integer, ForeignKey("tickets.id"), nullable=False)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    actor_role = Column(String(50), nullable=True)
    actor_name = Column(String(255), nullable=True)        # denormalised for immutability
    action = Column(String(100), nullable=False)           # e.g. "status_changed", "ai_classified"
    old_value = Column(Text, nullable=True)
    new_value = Column(Text, nullable=True)
    metadata_ = Column("metadata", JSON, nullable=True)   # extra context (AI output etc.)
    ip_address = Column(String(45), nullable=True)         # IPv4/IPv6
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Hash chain fields
    event_hash = Column(String(64), nullable=True)         # SHA256 hex of this event
    prev_hash = Column(String(64), nullable=True)          # SHA256 hex of previous event in chain

    ticket = relationship("Ticket", back_populates="events")
    actor = relationship("User", back_populates="events")

    __table_args__ = (
        Index("ix_events_ticket_created", "ticket_id", "created_at"),
    )

    def compute_hash(self, prev_hash: str = "0" * 64) -> str:
        """Compute SHA256(prev_hash || serialised_payload)."""
        payload = {
            "id": self.id,
            "ticket_id": self.ticket_id,
            "actor_id": self.actor_id,
            "action": self.action,
            "old_value": self.old_value,
            "new_value": self.new_value,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
        raw = prev_hash + json.dumps(payload, sort_keys=True)
        return hashlib.sha256(raw.encode()).hexdigest()


# ── Hotspot Predictions ───────────────────────────────────────────────────────

class HotspotPrediction(Base):
    __tablename__ = "hotspot_predictions"

    id = Column(Integer, primary_key=True, index=True)
    ward = Column(String(100), nullable=True)
    h3_cell = Column(String(20), nullable=True)            # H3 hex index string
    category = Column(String(100), nullable=True)
    cluster_id = Column(Integer, nullable=True)
    complaint_count = Column(Integer, default=0)
    predicted_volume = Column(Integer, nullable=True)      # 7-day forecast
    risk_score = Column(Float, nullable=True)              # 0-1
    reason = Column(Text, nullable=True)                   # plain-language explanation
    center_lat = Column(Float, nullable=True)
    center_lng = Column(Float, nullable=True)
    radius_km = Column(Float, nullable=True)
    generated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    forecast_start = Column(DateTime(timezone=True), nullable=True)
    forecast_end = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_hotspot_ward_category", "ward", "category"),
    )
