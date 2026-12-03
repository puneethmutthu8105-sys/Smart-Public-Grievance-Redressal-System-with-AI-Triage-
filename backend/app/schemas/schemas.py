"""
Pydantic schemas (request / response) for all API endpoints.
"""
from datetime import datetime
from typing import Optional, List, Any, Literal
from pydantic import BaseModel, EmailStr, field_validator, model_validator
import re


# ── Users ─────────────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    email: EmailStr
    phone: Optional[str] = None
    full_name: str
    password: str
    role: str = "citizen"
    ward: Optional[str] = None
    preferred_language: str = "en"

    @field_validator("phone", mode="before")
    @classmethod
    def empty_phone_to_none(cls, value: Optional[str]) -> Optional[str]:
        if isinstance(value, str):
            value = value.strip()
            if not value:
                return None
        return value

    @field_validator("password")
    @classmethod
    def strong_password(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class OfficerCreate(UserCreate):
    role: Literal["officer"] = "officer"


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user_id: int
    role: str
    full_name: str


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    ward: Optional[str]
    preferred_language: str
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class UserRegistrationOut(UserOut):
    phone_saved: bool


# ── Departments ───────────────────────────────────────────────────────────────

class DepartmentOut(BaseModel):
    id: int
    name: str
    code: str
    sla_hours: int
    email: Optional[str]
    is_active: bool

    model_config = {"from_attributes": True}


# ── Ticket Submission ─────────────────────────────────────────────────────────

class TicketCreate(BaseModel):
    title: str
    description: str
    category: Optional[str] = None
    address: Optional[str] = None
    ward: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    gps_accuracy: Optional[float] = None
    language: str = "en"
    # Anonymous submission fields
    submitter_name: Optional[str] = None
    submitter_email: Optional[str] = None
    submitter_phone: Optional[str] = None

    @field_validator("title")
    @classmethod
    def title_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Title cannot be empty")
        return v.strip()

    @field_validator("description")
    @classmethod
    def description_not_empty(cls, v: str) -> str:
        if len(v.strip()) < 10:
            raise ValueError("Description must be at least 10 characters")
        return v.strip()


class AssignedOfficerOut(BaseModel):
    id: int
    full_name: str
    email: str

    model_config = {"from_attributes": True}


class TicketOut(BaseModel):
    id: int
    ticket_number: str
    title: str
    description: str
    category: Optional[str]
    status: str
    priority: Optional[str]
    urgency_score: Optional[int]
    address: Optional[str]
    ward: Optional[str]
    latitude: Optional[float]
    longitude: Optional[float]
    department: Optional[DepartmentOut]
    assigned_officer: Optional[AssignedOfficerOut] = None
    ai_sentiment: Optional[str]
    ai_reasoning: Optional[str]
    ai_classification: Optional[Any] = None
    ai_override: bool = False
    affected_citizens_count: int
    parent_ticket_id: Optional[int] = None
    parent_ticket_number: Optional[str] = None
    sla_deadline: Optional[datetime]
    sla_breached: bool
    resolution_note: Optional[str]
    resolution_verified: Optional[bool]
    resolution_confidence: Optional[float] = None
    citizen_verified: Optional[bool]
    created_at: datetime
    updated_at: datetime
    resolved_at: Optional[datetime]

    model_config = {"from_attributes": True}

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> "TicketOut":
        """Populate parent_ticket_number from the _parent relationship if present."""
        instance = super().model_validate(obj, **kwargs)
        # _parent is the SQLAlchemy relationship name for the parent ticket row
        if instance.parent_ticket_id and hasattr(obj, "_parent") and obj._parent:
            instance.parent_ticket_number = obj._parent.ticket_number
        return instance


class TicketListOut(BaseModel):
    id: int
    ticket_number: str
    title: str
    category: Optional[str]
    status: str
    priority: Optional[str]
    urgency_score: Optional[int]
    ward: Optional[str]
    department: Optional[DepartmentOut]
    affected_citizens_count: int
    sla_breached: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class TicketStatusUpdate(BaseModel):
    status: str
    note: Optional[str] = None


class TicketWorkLog(BaseModel):
    """Officer adds a work-log step — independent of status changes."""
    step: str            # short step label, e.g. "Team Dispatched"
    note: str            # detailed progress note
    completion_pct: Optional[int] = None  # 0–100 optional progress %


class TicketAssign(BaseModel):
    officer_id: int
    note: Optional[str] = None


class TicketAIOverride(BaseModel):
    category: Optional[str] = None
    priority: Optional[str] = None
    department_id: Optional[int] = None
    reason: str


# ── Media ─────────────────────────────────────────────────────────────────────

class MediaOut(BaseModel):
    id: int
    ticket_id: int
    media_type: str
    file_path: str
    capture_lat: Optional[float]
    capture_lng: Optional[float]
    capture_timestamp: Optional[datetime]
    gps_verified: bool
    gps_spoof_flagged: bool
    vision_result: Optional[Any]
    created_at: datetime

    model_config = {"from_attributes": True}


# ── Events / Audit ────────────────────────────────────────────────────────────

class EventOut(BaseModel):
    id: int
    ticket_id: int
    actor_name: Optional[str]
    actor_role: Optional[str]
    action: str
    old_value: Optional[str]
    new_value: Optional[str]
    metadata_: Optional[Any]
    ip_address: Optional[str]
    event_hash: Optional[str]
    prev_hash: Optional[str]
    created_at: datetime

    model_config = {"from_attributes": True}


class AuditVerifyOut(BaseModel):
    ticket_id: int
    total_events: int
    valid: bool
    first_broken_event_id: Optional[int]
    message: str


# ── Dashboard KPIs ────────────────────────────────────────────────────────────

class DashboardKPI(BaseModel):
    total_open: int
    total_resolved: int
    total_sla_breached: int
    avg_resolution_hours: Optional[float]
    critical_open: int
    todays_submissions: int


class CategoryStat(BaseModel):
    category: str
    count: int


class DepartmentPerf(BaseModel):
    department: str
    total: int
    resolved: int
    avg_hours: Optional[float]
    sla_breach_rate: float


# ── Hotspot ───────────────────────────────────────────────────────────────────

class HotspotOut(BaseModel):
    id: int
    ward: Optional[str]
    h3_cell: Optional[str]
    category: Optional[str]
    complaint_count: int
    predicted_volume: Optional[int]
    risk_score: Optional[float]
    reason: Optional[str]
    center_lat: Optional[float]
    center_lng: Optional[float]
    radius_km: Optional[float]
    generated_at: datetime

    model_config = {"from_attributes": True}


# ── Auto-suggest ──────────────────────────────────────────────────────────────

class AutoSuggestResponse(BaseModel):
    category: str
    confidence: float
    alternatives: List[str]


# ── Citizen tracking (no login) ───────────────────────────────────────────────

class PublicTicketStatus(BaseModel):
    ticket_number: str
    title: str
    status: str
    priority: Optional[str]
    created_at: datetime
    updated_at: datetime
    ward: Optional[str]
    category: Optional[str]
    events: List[EventOut]
