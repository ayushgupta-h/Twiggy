from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from urllib.parse import unquote

TOKEN_COOKIE_NAME = "twiggy_token"
FIREBASE_SESSION_COOKIE_NAME = "twiggy_fb_token"
DEFAULT_TOKEN_SCOPES: tuple[str, ...] = (
    "mcp:read",
    "mcp:write",
    "commerce:read",
    "commerce:write",
)
GUEST_GROUP_SCOPES: tuple[str, ...] = ("group:read", "group:write")

# Matches Node.js crypto.scryptSync(password, salt, 64) default parameters: N=16384, r=8, p=1
_SCRYPT_N = 16384
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_KEY_LEN = 64


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_KEY_LEN,
    ).hex()
    return f"{salt}:{derived}"


def verify_password(password: str, stored: str) -> bool:
    parts = stored.split(":")
    if len(parts) != 2:
        return False
    salt, expected_hex = parts
    if not salt or not expected_hex:
        return False
    try:
        expected_bytes = bytes.fromhex(expected_hex)
    except ValueError:
        return False
    actual_bytes = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_KEY_LEN,
    )
    if len(actual_bytes) != len(expected_bytes):
        return False
    return hmac.compare_digest(actual_bytes, expected_bytes)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_bearer_token(prefix: str = "twg") -> tuple[str, str]:
    raw_token = f"{prefix}_{secrets.token_hex(32)}"
    return raw_token, hash_token(raw_token)


def parse_cookies(cookie_header: str | None) -> dict[str, str]:
    result: dict[str, str] = {}
    if not cookie_header:
        return result
    for part in cookie_header.split(";"):
        idx = part.find("=")
        if idx <= 0:
            continue
        key = part[:idx].strip()
        val = part[idx + 1 :].strip()
        if key:
            try:
                result[key] = unquote(val)
            except Exception:
                result[key] = val
    return result


def extract_bearer_token(
    authorization_header: str | None,
    cookie_header: str | None = None,
) -> str | None:
    if authorization_header:
        match = re.match(r"^Bearer\s+(.+)$", authorization_header.strip(), flags=re.IGNORECASE)
        if match and match.group(1):
            return match.group(1).strip()

    cookies = parse_cookies(cookie_header)
    cookie_token = cookies.get(TOKEN_COOKIE_NAME)
    return cookie_token.strip() if cookie_token else None


def extract_firebase_cookie(cookie_header: str | None) -> str | None:
    cookies = parse_cookies(cookie_header)
    val = cookies.get(FIREBASE_SESSION_COOKIE_NAME)
    return val.strip() if val else None
