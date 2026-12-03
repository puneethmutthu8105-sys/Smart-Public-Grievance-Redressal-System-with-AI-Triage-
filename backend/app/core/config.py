"""
Application configuration loaded from environment variables.
Never hardcode secrets — all sensitive values must come from .env
"""
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional
import secrets


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
    )

    # ── App ──────────────────────────────────────────────────────────────
    APP_NAME: str = "Smart Grievance Redressal System"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = False
    API_PREFIX: str = "/api/v1"
    ALLOWED_ORIGINS: list[str] = ["http://localhost:5173", "http://localhost:3000"]

    # ── Security ─────────────────────────────────────────────────────────
    SECRET_KEY: str = secrets.token_urlsafe(32)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 8   # 8 hours
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # ── Database ─────────────────────────────────────────────────────────
    DATABASE_URL: str = "sqlite+aiosqlite:///./grievance.db"
    # For PostgreSQL: postgresql+asyncpg://user:password@localhost:5432/grievance

    # ── Redis (optional for WebSocket pub/sub) ───────────────────────────
    REDIS_URL: Optional[str] = None

    # ── AI Providers ─────────────────────────────────────────────────────
    ANTHROPIC_API_KEY: Optional[str] = None
    GOOGLE_API_KEY: Optional[str] = None
    AI_PROVIDER: str = "anthropic"           # anthropic | google | mock
    AI_MODEL: str = "claude-3-5-sonnet-20241022"
    AI_VISION_MODEL: str = "claude-3-5-sonnet-20241022"

    # ── Geo ───────────────────────────────────────────────────────────────
    MAX_GPS_ACCURACY_METERS: float = 50.0
    MAX_GPS_AGE_SECONDS: int = 300            # 5 minutes
    GPS_SPOOF_THRESHOLD_METERS: float = 100.0
    RESOLUTION_PHOTO_MAX_DISTANCE_METERS: float = 50.0

    # ── Duplicate Detection ───────────────────────────────────────────────
    DUPLICATE_RADIUS_METERS: float = 100.0
    DUPLICATE_DAYS_WINDOW: int = 30
    DUPLICATE_TEXT_THRESHOLD: float = 0.80
    DUPLICATE_COMBINED_THRESHOLD: float = 0.75

    # ── File Storage ──────────────────────────────────────────────────────
    UPLOAD_DIR: str = "./uploads"
    MAX_FILE_SIZE_MB: int = 10
    ALLOWED_IMAGE_TYPES: list[str] = ["image/jpeg", "image/png", "image/webp"]

    # ── Notifications ─────────────────────────────────────────────────────
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USER: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    FROM_EMAIL: str = "noreply@grievance.gov.in"

    # ── Hotspot / Forecast ────────────────────────────────────────────────
    DBSCAN_EPS_KM: float = 0.5
    DBSCAN_MIN_SAMPLES: int = 3
    H3_RESOLUTION: int = 8
    FORECAST_DAYS: int = 7

settings = Settings()
