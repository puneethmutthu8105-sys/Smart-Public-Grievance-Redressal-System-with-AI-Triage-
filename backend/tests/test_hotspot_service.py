from datetime import datetime, timedelta, timezone

from app.services.hotspot_service import _as_utc


def test_as_utc_normalizes_naive_sqlite_timestamps():
    timestamp = datetime(2026, 12, 3, 12, 30)

    normalized = _as_utc(timestamp)

    assert normalized == datetime(2026, 12, 3, 12, 30, tzinfo=timezone.utc)


def test_as_utc_converts_aware_timestamps():
    timestamp = datetime(2026, 12, 3, 18, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))

    normalized = _as_utc(timestamp)

    assert normalized == datetime(2026, 12, 3, 12, 30, tzinfo=timezone.utc)
