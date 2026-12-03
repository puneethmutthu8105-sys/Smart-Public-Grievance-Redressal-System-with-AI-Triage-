"""
Geo-tagged photo processing:
  - Validate GPS accuracy and freshness
  - Read EXIF GPS and cross-check for spoofing
  - Burn watermark (lat/lng, address, datetime, ticket ID)
  - Save to upload directory
"""
import io
import math
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, Tuple

from PIL import Image, ImageDraw, ImageFont
from app.core.config import settings

logger = logging.getLogger(__name__)


# ── Haversine distance ────────────────────────────────────────────────────────

def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Return distance in metres between two lat/lon points."""
    R = 6_371_000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


# ── EXIF GPS reader ───────────────────────────────────────────────────────────

def _dms_to_decimal(dms, ref: str) -> float:
    """Convert EXIF DMS tuple to decimal degrees."""
    # piexif stores as ((d_num, d_den), (m_num, m_den), (s_num, s_den))
    d = dms[0][0] / dms[0][1]
    m = dms[1][0] / dms[1][1]
    s = dms[2][0] / dms[2][1]
    decimal = d + m / 60 + s / 3600
    if ref in ("S", "W"):
        decimal = -decimal
    return decimal


def read_exif_gps(image_bytes: bytes) -> Optional[Tuple[float, float]]:
    """Return (lat, lng) from EXIF or None."""
    try:
        import piexif
        exif_data = piexif.load(image_bytes)
        gps = exif_data.get("GPS", {})
        if not gps:
            return None
        lat_dms = gps.get(piexif.GPSIFD.GPSLatitude)
        lat_ref = gps.get(piexif.GPSIFD.GPSLatitudeRef)
        lng_dms = gps.get(piexif.GPSIFD.GPSLongitude)
        lng_ref = gps.get(piexif.GPSIFD.GPSLongitudeRef)
        if not all([lat_dms, lat_ref, lng_dms, lng_ref]):
            return None
        if isinstance(lat_ref, bytes):
            lat_ref = lat_ref.decode()
        if isinstance(lng_ref, bytes):
            lng_ref = lng_ref.decode()
        lat = _dms_to_decimal(lat_dms, lat_ref)
        lng = _dms_to_decimal(lng_dms, lng_ref)
        return lat, lng
    except Exception as exc:
        logger.warning(f"EXIF GPS read failed: {exc}")
        return None


# ── GPS validation ────────────────────────────────────────────────────────────

def validate_gps_capture(
    capture_lat: float,
    capture_lng: float,
    accuracy: float,
    capture_timestamp: datetime,
    image_bytes: bytes,
) -> dict:
    """
    Validate GPS metadata attached to a photo capture.

    Returns:
        {
          "valid": bool,
          "spoof_flagged": bool,
          "exif_lat": float | None,
          "exif_lng": float | None,
          "error": str | None
        }
    """
    result = {"valid": True, "spoof_flagged": False, "exif_lat": None, "exif_lng": None, "error": None}

    # 1. Accuracy check
    if accuracy > settings.MAX_GPS_ACCURACY_METERS:
        result["valid"] = False
        result["error"] = f"GPS accuracy {accuracy:.1f}m exceeds limit {settings.MAX_GPS_ACCURACY_METERS}m"
        return result

    # 2. Freshness check
    now = datetime.now(timezone.utc)
    # Make capture_timestamp timezone-aware if it isn't
    if capture_timestamp.tzinfo is None:
        capture_timestamp = capture_timestamp.replace(tzinfo=timezone.utc)
    age_seconds = (now - capture_timestamp).total_seconds()
    # Allow up to 30 seconds of future-skew (clock drift) but reject anything
    # genuinely stale.  Negative age_seconds means the timestamp is in the future.
    if age_seconds < -30:
        result["valid"] = False
        result["error"] = (
            f"GPS timestamp is {-age_seconds:.0f}s in the future — "
            "possible clock skew or spoofing"
        )
        return result
    if age_seconds > settings.MAX_GPS_AGE_SECONDS:
        result["valid"] = False
        result["error"] = (
            f"GPS timestamp is {age_seconds:.0f}s old "
            f"(limit {settings.MAX_GPS_AGE_SECONDS}s). "
            "Please capture a fresh photo."
        )
        return result

    # 3. EXIF cross-check
    exif_coords = read_exif_gps(image_bytes)
    if exif_coords:
        exif_lat, exif_lng = exif_coords
        result["exif_lat"] = exif_lat
        result["exif_lng"] = exif_lng
        dist = haversine_m(capture_lat, capture_lng, exif_lat, exif_lng)
        if dist > settings.GPS_SPOOF_THRESHOLD_METERS:
            result["spoof_flagged"] = True
            logger.warning(
                f"GPS spoof suspected: device {capture_lat},{capture_lng} "
                f"vs EXIF {exif_lat},{exif_lng} — {dist:.0f}m apart"
            )

    return result


# ── Watermark ─────────────────────────────────────────────────────────────────

def _get_font(size: int):
    """Return a PIL font; falls back to default if truetype not available."""
    try:
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)
    except Exception:
        try:
            return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", size)
        except Exception:
            return ImageFont.load_default()


def burn_watermark(
    image_bytes: bytes,
    lat: float,
    lng: float,
    address: str,
    dt: datetime,
    ticket_id: str,
) -> bytes:
    """
    Burn a text watermark into the bottom of the image.
    Returns the modified JPEG bytes.
    """
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    draw = ImageDraw.Draw(img)

    w, h = img.size
    font_size = max(14, w // 50)
    font = _get_font(font_size)

    lines = [
        f"Lat: {lat:.6f}, Lng: {lng:.6f}",
        address[:60] if address else "",
        dt.strftime("%Y-%m-%d %H:%M:%S UTC"),
        f"Ticket: {ticket_id}",
    ]

    # Semi-transparent black strip
    strip_height = (font_size + 6) * len(lines) + 10
    overlay = Image.new("RGBA", (w, strip_height), (0, 0, 0, 160))
    img_rgba = img.convert("RGBA")
    img_rgba.paste(overlay, (0, h - strip_height), overlay)
    img = img_rgba.convert("RGB")
    draw = ImageDraw.Draw(img)

    y = h - strip_height + 5
    for line in lines:
        if line:
            draw.text((5, y), line, fill=(255, 255, 255), font=font)
        y += font_size + 6

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


# ── Save uploaded file ────────────────────────────────────────────────────────

def save_upload(image_bytes: bytes, ticket_number: str, suffix: str = "before") -> str:
    """
    Save image to UPLOAD_DIR/<ticket_number>/<suffix>.jpg
    Returns relative path.
    """
    upload_dir = Path(settings.UPLOAD_DIR) / ticket_number
    upload_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{suffix}.jpg"
    dest = upload_dir / filename
    dest.write_bytes(image_bytes)
    return str(Path(ticket_number) / filename)


async def reverse_geocode(lat: float, lng: float) -> str:
    """
    Reverse geocode using Nominatim (free, no key).
    Falls back to coordinate string on error.
    """
    try:
        import httpx
        url = "https://nominatim.openstreetmap.org/reverse"
        params = {"lat": lat, "lon": lng, "format": "json"}
        headers = {"User-Agent": "SmartGrievanceSystem/1.0"}
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, params=params, headers=headers)
            data = resp.json()
            return data.get("display_name", f"{lat:.6f}, {lng:.6f}")
    except Exception:
        return f"{lat:.6f}, {lng:.6f}"
