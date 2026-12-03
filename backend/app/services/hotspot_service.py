"""
Hotspot detection and forecasting service.

Steps:
  1. Load geo-tagged tickets from the last 90 days
  2. Cluster using DBSCAN on lat/lng scaled to km
  3. For each cluster: compute complaint count, center, category breakdown
  4. Forecast next 7 days using moving average (Prophet optional)
  5. Assign risk score and plain-language reason
  6. Save to hotspot_predictions table
"""
import logging
import math
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.models.models import Ticket, HotspotPrediction
from app.core.config import settings

logger = logging.getLogger(__name__)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _haversine_km(lat1, lon1, lat2, lon2):
    R = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi/2)**2 + math.cos(phi1)*math.cos(phi2)*math.sin(dlambda/2)**2
    return 2 * R * math.asin(math.sqrt(a))


def _moving_average_forecast(counts: List[int], window: int = 7, days: int = 7) -> List[int]:
    """Simple moving average forecast for the next `days` values."""
    if not counts:
        return [0] * days
    effective_window = min(window, len(counts))
    ma = sum(counts[-effective_window:]) / effective_window
    # Add slight trend: compare last window vs previous window
    if len(counts) >= effective_window * 2:
        prev_ma = sum(counts[-effective_window*2:-effective_window]) / effective_window
        trend = (ma - prev_ma) / effective_window
    else:
        trend = 0
    return [max(0, round(ma + trend * i)) for i in range(1, days + 1)]


def _build_reason(category: str, cluster_count: int, weekly_counts: List[int], ward: Optional[str]) -> str:
    """Generate a plain-language hotspot explanation."""
    if len(weekly_counts) >= 2:
        recent = weekly_counts[-1] if weekly_counts else 0
        previous = weekly_counts[-2] if len(weekly_counts) > 1 else recent
        ratio = recent / previous if previous else 1.0
    else:
        ratio = 1.0

    location = f" near {ward}" if ward else ""
    if ratio >= 3:
        return (f"{category} complaints up {ratio:.0f}x{location}. "
                f"{cluster_count} complaints clustered in this zone — high risk of escalation.")
    elif ratio >= 1.5:
        return (f"Rising {category} complaints{location}: "
                f"{cluster_count} tickets in the last 90 days with {ratio:.1f}x weekly growth.")
    else:
        return (f"{cluster_count} {category} complaints{location}. "
                f"Persistent civic issue — recommend proactive inspection.")


async def compute_and_save_hotspots(db: AsyncSession) -> int:
    """
    Main entry point. Returns number of hotspot records saved.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=90)

    result = await db.execute(
        select(
            Ticket.id, Ticket.latitude, Ticket.longitude,
            Ticket.category, Ticket.ward, Ticket.created_at,
        )
        .where(and_(
            Ticket.latitude != None,
            Ticket.longitude != None,
            Ticket.created_at >= cutoff,
        ))
    )
    rows = result.fetchall()

    if not rows:
        logger.info("No geo-tagged tickets found for hotspot computation")
        return 0

    # Try DBSCAN clustering
    try:
        import numpy as np
        from sklearn.cluster import DBSCAN

        coords = np.array([[r.latitude, r.longitude] for r in rows])
        # Convert eps from km to radians for haversine metric
        eps_rad = settings.DBSCAN_EPS_KM / 6371.0

        db_scan = DBSCAN(
            eps=eps_rad,
            min_samples=settings.DBSCAN_MIN_SAMPLES,
            algorithm="ball_tree",
            metric="haversine",
        )
        labels = db_scan.fit_predict(np.radians(coords))

        clusters = defaultdict(list)
        for idx, label in enumerate(labels):
            if label >= 0:   # -1 = noise
                clusters[label].append(rows[idx])

    except ImportError:
        logger.warning("scikit-learn not available — skipping clustering")
        return 0

    # Clear old predictions
    old = await db.execute(select(HotspotPrediction))
    for hp in old.scalars():
        await db.delete(hp)

    saved = 0
    now = datetime.now(timezone.utc)

    for cluster_id, tickets in clusters.items():
        # Dominant category
        categories = Counter(t.category for t in tickets if t.category)
        if not categories:
            continue
        top_category = categories.most_common(1)[0][0]

        # Dominant ward
        wards = Counter(t.ward for t in tickets if t.ward)
        top_ward = wards.most_common(1)[0][0] if wards else None

        # Cluster center
        lats = [t.latitude for t in tickets]
        lngs = [t.longitude for t in tickets]
        center_lat = sum(lats) / len(lats)
        center_lng = sum(lngs) / len(lngs)
        radius_km = max(_haversine_km(center_lat, center_lng, t.latitude, t.longitude) for t in tickets)

        # Weekly complaint counts (last 12 weeks)
        weekly: List[int] = []
        created_at_values = [_as_utc(ticket.created_at) for ticket in tickets]
        for week_back in range(12, 0, -1):
            week_start = now - timedelta(weeks=week_back)
            week_end = now - timedelta(weeks=week_back - 1)
            count = sum(1 for created_at in created_at_values if week_start <= created_at < week_end)
            weekly.append(count)

        forecast = _moving_average_forecast(weekly, window=4, days=settings.FORECAST_DAYS)
        predicted_volume = sum(forecast)

        # Risk score: combination of cluster size, category severity, trend
        severity_map = {"Drainage": 1.0, "Roads": 0.9, "Water Supply": 0.9,
                        "Electricity": 0.8, "Public Safety": 1.0,
                        "Garbage": 0.6, "Street Lights": 0.5}
        severity = severity_map.get(top_category, 0.5)
        trend_ratio = weekly[-1] / max(1, sum(weekly[:6]) / 6) if weekly else 1.0
        risk_score = min(1.0, (len(tickets) / 20) * severity * min(trend_ratio, 3.0) / 3.0)

        reason = _build_reason(top_category, len(tickets), weekly, top_ward)

        hp = HotspotPrediction(
            ward=top_ward,
            category=top_category,
            cluster_id=int(cluster_id),
            complaint_count=len(tickets),
            predicted_volume=predicted_volume,
            risk_score=round(risk_score, 3),
            reason=reason,
            center_lat=center_lat,
            center_lng=center_lng,
            radius_km=round(radius_km, 3),
            generated_at=now,
            forecast_start=now,
            forecast_end=now + timedelta(days=settings.FORECAST_DAYS),
        )
        db.add(hp)
        saved += 1

    await db.flush()
    logger.info(f"Saved {saved} hotspot records")
    return saved
