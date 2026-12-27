from __future__ import annotations

import base64
import json
import re
import time
from dataclasses import dataclass
from typing import Any

import httpx
from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding

from twiggy_backend.config import get_settings

GOOGLE_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
)
CLOCK_SKEW_SECONDS = 300

_cert_cache: tuple[float, dict[str, str]] | None = None


@dataclass(frozen=True)
class VerifiedFirebaseUser:
    uid: str
    email: str | None
    name: str | None
    picture: str | None
    email_verified: bool


def is_firebase_server_configured() -> bool:
    return bool(get_settings().firebase_project_id)


def _decode_b64url(segment: str) -> bytes:
    pad = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + pad)


def _decode_b64url_json(segment: str) -> dict[str, Any] | None:
    try:
        parsed = json.loads(_decode_b64url(segment).decode("utf-8"))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _parse_max_age_sec(cache_control: str | None) -> int:
    if not cache_control:
        return 3600
    m = re.search(r"max-age=(\d+)", cache_control, flags=re.IGNORECASE)
    if not m:
        return 3600
    secs = int(m.group(1))
    return secs if secs > 0 else 60


async def _fetch_google_public_certs(force_refresh: bool = False) -> dict[str, str] | None:
    global _cert_cache
    now = time.time()
    if not force_refresh and _cert_cache is not None and _cert_cache[0] > now:
        return _cert_cache[1]
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            res = await client.get(GOOGLE_CERTS_URL, headers={"Cache-Control": "no-store"})
            res.raise_for_status()
            data = res.json()
        if not isinstance(data, dict):
            return None
        certs = {str(k): str(v) for k, v in data.items() if isinstance(v, str)}
        ttl = _parse_max_age_sec(res.headers.get("cache-control"))
        _cert_cache = (now + ttl, certs)
        return certs
    except Exception:
        return None


async def verify_firebase_id_token(id_token: str) -> VerifiedFirebaseUser | None:
    project_id = get_settings().firebase_project_id
    if not project_id:
        return None

    parts = id_token.strip().split(".")
    if len(parts) != 3:
        return None
    header_b64, payload_b64, sig_b64 = parts
    header = _decode_b64url_json(header_b64)
    payload = _decode_b64url_json(payload_b64)
    if not header or not payload:
        return None

    kid = header.get("kid")
    if header.get("alg") != "RS256" or not isinstance(kid, str) or not kid:
        return None

    now_sec = int(time.time())
    expected_iss = f"https://securetoken.google.com/{project_id}"
    sub = payload.get("sub")
    exp = payload.get("exp")
    iat = payload.get("iat")
    auth_time = payload.get("auth_time")

    if payload.get("aud") != project_id:
        return None
    if payload.get("iss") != expected_iss:
        return None
    if not isinstance(sub, str) or not (1 <= len(sub) <= 128):
        return None
    if not isinstance(exp, (int, float)) or exp <= now_sec:
        return None
    if not isinstance(iat, (int, float)) or iat > now_sec + CLOCK_SKEW_SECONDS:
        return None
    if not isinstance(auth_time, (int, float)) or auth_time > now_sec + CLOCK_SKEW_SECONDS:
        return None

    certs = await _fetch_google_public_certs(False)
    pem = certs.get(kid) if certs else None
    if not pem:
        certs = await _fetch_google_public_certs(True)
        pem = certs.get(kid) if certs else None
    if not pem:
        return None

    try:
        cert = x509.load_pem_x509_certificate(pem.encode("utf-8"))
        public_key = cert.public_key()
        signed_content = f"{header_b64}.{payload_b64}".encode("utf-8")
        signature = _decode_b64url(sig_b64)
        public_key.verify(signature, signed_content, padding.PKCS1v15(), hashes.SHA256())  # type: ignore[union-attr]
    except (InvalidSignature, Exception):
        return None

    return VerifiedFirebaseUser(
        uid=sub,
        email=payload.get("email") if isinstance(payload.get("email"), str) else None,
        name=payload.get("name") if isinstance(payload.get("name"), str) else None,
        picture=payload.get("picture") if isinstance(payload.get("picture"), str) else None,
        email_verified=payload.get("email_verified") is True,
    )
