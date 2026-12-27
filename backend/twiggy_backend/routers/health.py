from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter

from twiggy_backend.config import get_settings

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
async def health() -> dict[str, object]:
    settings = get_settings()
    return {
        "ok": True,
        "service": "twiggy-python-backend",
        "db_configured": settings.has_database,
        "firebase_configured": bool(settings.firebase_project_id),
        "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
