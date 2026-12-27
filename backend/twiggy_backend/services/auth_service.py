from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Sequence

from fastapi import Request
from sqlalchemy import delete, or_, select

from twiggy_backend.config import get_settings
from twiggy_backend.db.models import ApiToken, User
from twiggy_backend.db.session import get_session
from twiggy_backend.domain.auth import (
    DEFAULT_TOKEN_SCOPES,
    extract_bearer_token,
    extract_firebase_cookie,
    generate_bearer_token,
    hash_password,
    hash_token,
    verify_password,
)
from twiggy_backend.domain.cities import get_city_info, normalize_city
from twiggy_backend.domain.guardrails import normalize_allergens, normalize_diet
from twiggy_backend.lib.firebase_verify import (
    is_firebase_server_configured,
    verify_firebase_id_token,
)


def _iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def to_safe_user(row: User) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "email": row.email,
        "name": row.name,
        "city": row.city,
        "address": row.address,
        "lat": float(row.lat),
        "lng": float(row.lng),
        "diet": normalize_diet(row.diet),
        "allergens": normalize_allergens(row.allergens),
        "default_budget": int(row.default_budget),
        "is_eval_user": bool(row.is_eval_user),
        "created_at": _iso(row.created_at),
    }


def issue_token_for_user(
    user_id: uuid.UUID,
    scopes: Sequence[str] = DEFAULT_TOKEN_SCOPES,
    ttl_hours: int = 24 * 7,
) -> tuple[str, datetime]:
    raw_token, token_hash = generate_bearer_token("twg")
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)
    with get_session() as db:
        db.add(
            ApiToken(
                user_id=user_id,
                token_hash=token_hash,
                scopes=list(scopes),
                expires_at=expires_at,
            )
        )
        db.commit()
    return raw_token, expires_at


def authenticate_bearer_token(
    raw_token: str | None,
    required_scopes: Sequence[str] = (),
) -> dict[str, Any]:
    if not raw_token or not raw_token.strip():
        return {
            "ok": False,
            "status": 401,
            "code": "UNAUTHORIZED",
            "message": "Missing Authorization Bearer token",
        }

    token = raw_token.strip()
    token_hash = hash_token(token)
    now = datetime.now(timezone.utc)

    with get_session() as db:
        stmt = (
            select(ApiToken, User)
            .join(User, ApiToken.user_id == User.id)
            .where(ApiToken.token_hash == token_hash, ApiToken.expires_at > now)
            .limit(1)
        )
        found = db.execute(stmt).first()
        if not found:
            expired = db.execute(
                select(ApiToken.id).where(ApiToken.token_hash == token_hash).limit(1)
            ).first()
            return {
                "ok": False,
                "status": 401,
                "code": "TOKEN_EXPIRED" if expired else "INVALID_TOKEN",
                "message": (
                    "Bearer token has expired. Issue a new token via login or POST /api/eval/token."
                    if expired
                    else "Invalid Bearer token."
                ),
            }

        api_token, user_row = found
        if required_scopes:
            scope_set = set(api_token.scopes or [])
            missing = [s for s in required_scopes if s not in scope_set]
            if missing:
                return {
                    "ok": False,
                    "status": 403,
                    "code": "FORBIDDEN",
                    "message": f"Insufficient token scope. Missing: {', '.join(missing)}",
                }

        return {
            "ok": True,
            "user": to_safe_user(user_row),
            "scopes": list(api_token.scopes or []),
            "token_id": str(api_token.id),
            "raw_token": token,
        }


def build_fallback_firebase_user(
    uid: str,
    email: str | None,
    name: str | None,
    defaults: dict[str, Any] | None = None,
) -> dict[str, Any]:
    defaults = defaults or {}
    city_info = get_city_info(defaults.get("city") or "Bengaluru")
    norm_email = (email or f"{uid}@firebase.local").strip().lower()
    display_name = (
        str(defaults.get("name") or "").strip()
        or str(name or "").strip()
        or norm_email.split("@")[0]
        or "Twiggy User"
    )
    return {
        "id": uid,
        "email": norm_email,
        "name": display_name,
        "city": city_info.name,
        "address": city_info.default_address,
        "lat": city_info.lat,
        "lng": city_info.lng,
        "diet": normalize_diet(defaults.get("diet")),
        "allergens": normalize_allergens(defaults.get("allergens")),
        "default_budget": int(defaults.get("default_budget", 500)),
        "is_eval_user": False,
        "created_at": _iso(datetime.now(timezone.utc)),
    }


def sync_firebase_user_and_issue_token(
    uid: str,
    email: str | None,
    name: str | None,
    defaults: dict[str, Any] | None = None,
) -> dict[str, Any]:
    defaults = defaults or {}
    norm_email = (email or f"{uid}@firebase.local").strip().lower()
    display_name = (
        str(defaults.get("name") or "").strip()
        or str(name or "").strip()
        or norm_email.split("@")[0]
        or "Twiggy User"
    )

    with get_session() as db:
        existing = db.execute(
            select(User).where(or_(User.firebase_uid == uid, User.email == norm_email)).limit(1)
        ).scalar_one_or_none()
        if existing:
            if existing.firebase_uid != uid:
                existing.firebase_uid = uid
                db.commit()
                db.refresh(existing)
            user_row = existing
        else:
            city_info = get_city_info(defaults.get("city") or "Bengaluru")
            user_row = User(
                firebase_uid=uid,
                email=norm_email,
                password_hash=hash_password(str(uuid.uuid4())),
                name=display_name,
                city=city_info.name,
                address=city_info.default_address,
                lat=city_info.lat,
                lng=city_info.lng,
                diet=normalize_diet(defaults.get("diet")),
                allergens=normalize_allergens(defaults.get("allergens")),
                default_budget=int(defaults.get("default_budget", 500)),
                is_eval_user=False,
            )
            db.add(user_row)
            db.commit()
            db.refresh(user_row)

        safe_user = to_safe_user(user_row)
        user_id = user_row.id

    raw_token, expires_at = issue_token_for_user(user_id)
    return {
        "user": safe_user,
        "token": raw_token,
        "expires_at": _iso(expires_at),
    }


async def authenticate_request(
    request: Request,
    required_scopes: Sequence[str] = (),
) -> dict[str, Any]:
    raw_token = extract_bearer_token(
        request.headers.get("authorization"),
        request.headers.get("cookie"),
    )
    if raw_token:
        return authenticate_bearer_token(raw_token, required_scopes)

    fb_cookie = extract_firebase_cookie(request.headers.get("cookie"))
    if fb_cookie and is_firebase_server_configured() and get_settings().has_database:
        try:
            verified = await verify_firebase_id_token(fb_cookie)
            if verified:
                synced = sync_firebase_user_and_issue_token(
                    verified.uid, verified.email, verified.name
                )
                return {
                    "ok": True,
                    "user": synced["user"],
                    "scopes": list(DEFAULT_TOKEN_SCOPES),
                    "token_id": "firebase_id_token",
                    "raw_token": synced["token"],
                }
        except Exception:
            pass

    return {
        "ok": False,
        "status": 401,
        "code": "UNAUTHORIZED",
        "message": "Missing Authorization Bearer token",
    }


def signup_user(payload: dict[str, Any]) -> dict[str, Any]:
    norm_email = str(payload["email"]).strip().lower()
    with get_session() as db:
        existing = db.execute(
            select(User.id).where(User.email == norm_email).limit(1)
        ).first()
        if existing:
            return {
                "ok": False,
                "status": 409,
                "code": "EMAIL_EXISTS",
                "message": "An account with this email already exists.",
            }
        city_info = get_city_info(payload.get("city") or "Bengaluru")
        user_row = User(
            email=norm_email,
            password_hash=hash_password(str(payload["password"])),
            name=str(payload["name"]).strip(),
            city=city_info.name,
            address=str(payload.get("address") or "").strip() or city_info.default_address,
            lat=float(payload["lat"]) if payload.get("lat") is not None else city_info.lat,
            lng=float(payload["lng"]) if payload.get("lng") is not None else city_info.lng,
            diet=normalize_diet(payload.get("diet")),
            allergens=normalize_allergens(payload.get("allergens")),
            default_budget=int(payload.get("default_budget", 500)),
            is_eval_user=False,
        )
        db.add(user_row)
        db.commit()
        db.refresh(user_row)
        safe = to_safe_user(user_row)
        uid = user_row.id

    raw_token, expires_at = issue_token_for_user(uid)
    return {"ok": True, "user": safe, "token": raw_token, "expires_at": _iso(expires_at)}


def login_user(email: str, password: str) -> dict[str, Any]:
    norm_email = email.strip().lower()
    with get_session() as db:
        user_row = db.execute(
            select(User).where(User.email == norm_email).limit(1)
        ).scalar_one_or_none()
        if not user_row or not verify_password(password, user_row.password_hash):
            return {
                "ok": False,
                "status": 401,
                "code": "INVALID_CREDENTIALS",
                "message": "Invalid email or password.",
            }
        safe = to_safe_user(user_row)
        uid = user_row.id

    raw_token, expires_at = issue_token_for_user(uid)
    return {"ok": True, "user": safe, "token": raw_token, "expires_at": _iso(expires_at)}


def revoke_token(raw_token: str | None) -> None:
    if not raw_token:
        return
    with get_session() as db:
        db.execute(delete(ApiToken).where(ApiToken.token_hash == hash_token(raw_token)))
        db.commit()


def update_user_profile(user_id: str, patch: dict[str, Any]) -> dict[str, Any]:
    with get_session() as db:
        row = db.get(User, uuid.UUID(user_id))
        if not row:
            raise LookupError("User not found while updating profile.")

        city_changed = False
        if "city" in patch and patch["city"] is not None:
            new_city = normalize_city(patch["city"]) or str(patch["city"])
            city_changed = new_city != row.city
            city_info = get_city_info(patch["city"])
            row.city = city_info.name
        else:
            city_info = get_city_info(row.city)

        if "name" in patch and patch["name"] is not None:
            row.name = str(patch["name"]).strip()
        if "address" in patch and patch["address"] is not None:
            row.address = str(patch["address"]).strip()
        elif city_changed:
            row.address = city_info.default_address

        if "lat" in patch and patch["lat"] is not None:
            row.lat = float(patch["lat"])
        elif city_changed:
            row.lat = city_info.lat

        if "lng" in patch and patch["lng"] is not None:
            row.lng = float(patch["lng"])
        elif city_changed:
            row.lng = city_info.lng

        if "diet" in patch and patch["diet"] is not None:
            row.diet = normalize_diet(patch["diet"])
        if "allergens" in patch and patch["allergens"] is not None:
            row.allergens = normalize_allergens(patch["allergens"])
        if "default_budget" in patch and patch["default_budget"] is not None:
            row.default_budget = int(patch["default_budget"])

        db.commit()
        db.refresh(row)
        return to_safe_user(row)


def create_eval_user_and_token(payload: dict[str, Any]) -> dict[str, Any]:
    city_info = get_city_info(payload.get("city") or "Bengaluru")
    diet = normalize_diet(payload.get("diet"))
    allergens = normalize_allergens(payload.get("allergens"))
    budget = int(payload.get("budget", 500))
    lat = float(payload["lat"]) if payload.get("lat") is not None else city_info.lat
    lng = float(payload["lng"]) if payload.get("lng") is not None else city_info.lng
    address = str(payload.get("address") or "").strip() or city_info.default_address
    email = f"eval-{uuid.uuid4()}@twiggy.local"

    with get_session() as db:
        row = User(
            email=email,
            password_hash=hash_password(str(uuid.uuid4())),
            name=str(payload.get("name") or "").strip() or f"Eval User ({city_info.name})",
            city=city_info.name,
            address=address,
            lat=lat,
            lng=lng,
            diet=diet,
            allergens=allergens,
            default_budget=budget,
            is_eval_user=True,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        uid = row.id

    raw_token, expires_at = issue_token_for_user(uid, DEFAULT_TOKEN_SCOPES, ttl_hours=24)
    return {
        "token": raw_token,
        "token_type": "Bearer",
        "user_id": str(uid),
        "email": email,
        "profile": {
            "diet": diet,
            "allergens": allergens,
            "city": city_info.name,
            "budget": budget,
            "lat": lat,
            "lng": lng,
            "address": address,
        },
        "expires_at": _iso(expires_at),
    }
