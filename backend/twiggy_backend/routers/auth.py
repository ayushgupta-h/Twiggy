from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from twiggy_backend.config import get_settings
from twiggy_backend.domain.auth import (
    FIREBASE_SESSION_COOKIE_NAME,
    TOKEN_COOKIE_NAME,
    extract_bearer_token,
)
from twiggy_backend.lib.firebase_verify import verify_firebase_id_token
from twiggy_backend.services.auth_service import (
    authenticate_request,
    build_fallback_firebase_user,
    create_eval_user_and_token,
    login_user,
    revoke_token,
    signup_user,
    sync_firebase_user_and_issue_token,
    update_user_profile,
)

router = APIRouter(prefix="/api", tags=["auth"])


class SignupBody(BaseModel):
    email: str
    password: str = Field(min_length=6)
    name: str = Field(min_length=1, max_length=120)
    city: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    diet: str | None = None
    allergens: list[str] | None = None
    default_budget: int | None = Field(default=None, ge=0, le=100000)


class LoginBody(BaseModel):
    email: str
    password: str = Field(min_length=1)


class FirebaseBody(BaseModel):
    idToken: str = Field(min_length=10)
    profile: dict[str, Any] | None = None


class ProfilePatchBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    city: str | None = None
    address: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    diet: str | None = None
    allergens: list[str] | None = None
    default_budget: int | None = Field(default=None, ge=0, le=100000)


class EvalTokenBody(BaseModel):
    diet: str = "veg"
    allergens: list[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: int = Field(default=500, ge=0, le=100000)
    name: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None


@router.post("/auth/signup")
async def auth_signup(body: SignupBody) -> JSONResponse:
    settings = get_settings()
    if not settings.has_database:
        return JSONResponse(
            {"ok": False, "error": {"code": "DATABASE_NOT_CONFIGURED", "message": "DATABASE_URL is not configured."}},
            status_code=503,
        )
    res = signup_user(body.model_dump())
    if not res["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": res["code"], "message": res["message"]}},
            status_code=res["status"],
        )
    resp = JSONResponse(
        {"ok": True, "data": {"user": res["user"], "token": res["token"], "expires_at": res["expires_at"]}},
        status_code=201,
    )
    resp.set_cookie(
        key=TOKEN_COOKIE_NAME,
        value=res["token"],
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        path="/",
        expires=datetime.fromisoformat(res["expires_at"].replace("Z", "+00:00")),
    )
    return resp


@router.post("/auth/login")
async def auth_login(body: LoginBody) -> JSONResponse:
    settings = get_settings()
    if not settings.has_database:
        return JSONResponse(
            {"ok": False, "error": {"code": "DATABASE_NOT_CONFIGURED", "message": "DATABASE_URL is not configured."}},
            status_code=503,
        )
    res = login_user(body.email, body.password)
    if not res["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": res["code"], "message": res["message"]}},
            status_code=res["status"],
        )
    resp = JSONResponse(
        {"ok": True, "data": {"user": res["user"], "token": res["token"], "expires_at": res["expires_at"]}}
    )
    resp.set_cookie(
        key=TOKEN_COOKIE_NAME,
        value=res["token"],
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        path="/",
        expires=datetime.fromisoformat(res["expires_at"].replace("Z", "+00:00")),
    )
    return resp


@router.post("/auth/logout")
async def auth_logout(request: Request) -> JSONResponse:
    settings = get_settings()
    token = extract_bearer_token(request.headers.get("authorization"), request.headers.get("cookie"))
    if token and settings.has_database:
        try:
            revoke_token(token)
        except Exception:
            pass
    resp = JSONResponse({"ok": True, "data": {"logged_out": True}})
    for name in (TOKEN_COOKIE_NAME, FIREBASE_SESSION_COOKIE_NAME):
        resp.set_cookie(
            key=name,
            value="",
            httponly=True,
            samesite="lax",
            secure=settings.is_production,
            path="/",
            max_age=0,
        )
    return resp


@router.get("/auth/me")
async def auth_me(request: Request) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": auth["code"], "message": auth["message"]}},
            status_code=auth["status"],
        )
    return JSONResponse({"ok": True, "data": {"user": auth["user"], "scopes": auth["scopes"]}})


@router.post("/auth/firebase")
async def auth_firebase(body: FirebaseBody) -> JSONResponse:
    settings = get_settings()
    verified = await verify_firebase_id_token(body.idToken)
    if not verified:
        return JSONResponse(
            {"ok": False, "error": {"code": "INVALID_FIREBASE_TOKEN", "message": "Invalid or expired Firebase ID token."}},
            status_code=401,
        )
    if settings.has_database:
        try:
            synced = sync_firebase_user_and_issue_token(
                verified.uid, verified.email, verified.name, body.profile
            )
            resp = JSONResponse(
                {"ok": True, "data": {"user": synced["user"], "token": synced["token"], "expires_at": synced["expires_at"]}}
            )
            resp.set_cookie(
                key=FIREBASE_SESSION_COOKIE_NAME,
                value=body.idToken,
                httponly=True,
                samesite="lax",
                secure=settings.is_production,
                path="/",
                max_age=3600,
            )
            resp.set_cookie(
                key=TOKEN_COOKIE_NAME,
                value=synced["token"],
                httponly=True,
                samesite="lax",
                secure=settings.is_production,
                path="/",
                expires=datetime.fromisoformat(synced["expires_at"].replace("Z", "+00:00")),
            )
            return resp
        except Exception:
            pass

    fallback = build_fallback_firebase_user(verified.uid, verified.email, verified.name, body.profile)
    resp = JSONResponse({"ok": True, "data": {"user": fallback}})
    resp.set_cookie(
        key=FIREBASE_SESSION_COOKIE_NAME,
        value=body.idToken,
        httponly=True,
        samesite="lax",
        secure=settings.is_production,
        path="/",
        max_age=3600,
    )
    return resp


@router.post("/eval/token")
async def eval_token(request: Request) -> JSONResponse:
    settings = get_settings()
    if settings.eval_token_secret:
        provided = request.headers.get("x-eval-secret")
        if provided != settings.eval_token_secret:
            return JSONResponse(
                {"ok": False, "error": {"code": "FORBIDDEN", "message": "Invalid or missing x-eval-secret header."}},
                status_code=403,
            )
    raw = await request.body()
    data: dict[str, Any] = {}
    if raw.strip():
        try:
            import json
            data = json.loads(raw)
        except Exception:
            return JSONResponse(
                {"ok": False, "error": {"code": "INVALID_JSON", "message": "Request body must be valid JSON."}},
                status_code=400,
            )
    try:
        parsed = EvalTokenBody.model_validate(data)
    except Exception as exc:
        return JSONResponse(
            {"ok": False, "error": {"code": "VALIDATION_ERROR", "message": str(exc)}},
            status_code=400,
        )
    issued = create_eval_user_and_token(parsed.model_dump())
    return JSONResponse(issued, status_code=200)


@router.get("/profile")
async def get_profile(request: Request) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": auth["code"], "message": auth["message"]}},
            status_code=auth["status"],
        )
    return JSONResponse({"ok": True, "data": {"profile": auth["user"]}})


@router.patch("/profile")
async def patch_profile(request: Request, body: ProfilePatchBody) -> JSONResponse:
    auth = await authenticate_request(request)
    if not auth["ok"]:
        return JSONResponse(
            {"ok": False, "error": {"code": auth["code"], "message": auth["message"]}},
            status_code=auth["status"],
        )
    patch = body.model_dump(exclude_unset=True)
    updated = update_user_profile(auth["user"]["id"], patch)
    return JSONResponse({"ok": True, "data": {"profile": updated}})
