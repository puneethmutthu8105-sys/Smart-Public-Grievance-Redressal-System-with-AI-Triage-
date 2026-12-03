"""
Ticket number generator and SLA calculator helpers.
"""
import random
import string
from datetime import datetime, timedelta, timezone
from typing import Optional


def generate_ticket_number() -> str:
    """Generate a human-readable unique ticket number: GRV-YYYYMMDD-XXXXXX"""
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    suffix = "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
    return f"GRV-{today}-{suffix}"


def compute_sla_deadline(priority: Optional[str], sla_hours: int = 72) -> datetime:
    """Compute SLA deadline based on priority and department SLA."""
    priority_multipliers = {
        "Critical": 0.25,   # 25% of base SLA
        "High": 0.5,
        "Medium": 1.0,
        "Low": 1.5,
    }
    multiplier = priority_multipliers.get(priority or "Medium", 1.0)
    hours = max(4, int(sla_hours * multiplier))
    return datetime.now(timezone.utc) + timedelta(hours=hours)
