import hashlib
import hmac
import os
import secrets

from fastapi import HTTPException, Request
from itsdangerous import BadSignature, URLSafeTimedSerializer

USER_SESSION_COOKIE = "xrayradar_user_session"
ADMIN_SESSION_COOKIE = "xrayradar_session"
OAUTH_STATE_COOKIE = "xrayradar_oauth_state"

USER_SESSION_MAX_AGE = 60 * 60 * 24 * 30  # 30 days
ADMIN_SESSION_MAX_AGE = 60 * 60 * 12  # 12 hours
OAUTH_STATE_MAX_AGE = 600  # 10 minutes

# Each cookie kind is signed with its own salt so a value issued for one purpose
# (e.g. a user session) can never be replayed as another (e.g. an admin session).
_USER_SESSION_SALT = "xrayradar-user-session-v2"
_ADMIN_SESSION_SALT = "xrayradar-admin-session-v2"
_OAUTH_STATE_SALT = "xrayradar-oauth-state-v2"


def _is_production() -> bool:
    return (os.getenv("XRAYRADAR_ENV") or "").strip().lower() == "production"


def cookie_secure() -> bool:
    raw = (os.getenv("XRAYRADAR_COOKIE_SECURE") or "").strip().lower()
    if raw in {"1", "true", "yes", "on"}:
        return True
    if raw in {"0", "false", "no", "off"}:
        return False
    return _is_production()


def _session_secret() -> str:
    secret = (os.getenv("XRAYRADAR_SESSION_SECRET") or "").strip()
    if not secret:
        raise RuntimeError("XRAYRADAR_SESSION_SECRET is not set")
    return secret


def _timed(salt: str) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(secret_key=_session_secret(), salt=salt)


def _load_timed(raw: str | None, *, salt: str, max_age: int) -> dict | None:
    value = (raw or "").strip()
    if not value:
        return None
    try:
        payload = _timed(salt).loads(value, max_age=max_age)
    except (BadSignature, RuntimeError):
        # SignatureExpired is a BadSignature subclass.
        return None
    return payload if isinstance(payload, dict) else None


def password_version(password_hash: str | None) -> str:
    """Short digest of the stored password hash. Embedded in user sessions so that
    changing or resetting the password invalidates every existing session."""
    return hashlib.sha256((password_hash or "").encode("utf-8")).hexdigest()[:16]


def make_user_session_cookie(*, email: str, password_hash: str | None) -> str:
    return _timed(_USER_SESSION_SALT).dumps(
        {"email": email.strip().lower(), "pv": password_version(password_hash)}
    )


def load_user_session(request: Request) -> dict | None:
    """Return the verified user-session payload ({"email", "pv"}) or None."""
    payload = _load_timed(
        request.cookies.get(USER_SESSION_COOKIE),
        salt=_USER_SESSION_SALT,
        max_age=USER_SESSION_MAX_AGE,
    )
    if payload is None:
        return None
    email = str(payload.get("email") or "").strip().lower()
    if not email:
        return None
    return {"email": email, "pv": str(payload.get("pv") or "")}


def make_admin_session_cookie(email: str) -> str:
    return _timed(_ADMIN_SESSION_SALT).dumps({"email": email.strip().lower()})


def make_oauth_state_cookie(state: str) -> str:
    return _timed(_OAUTH_STATE_SALT).dumps({"state": state})


def load_oauth_state(raw: str | None) -> str | None:
    payload = _load_timed(raw, salt=_OAUTH_STATE_SALT, max_age=OAUTH_STATE_MAX_AGE)
    if payload is None:
        return None
    return str(payload.get("state") or "") or None


def parse_admin_allowlist() -> set[str]:
    raw = (os.getenv("XRAYRADAR_ADMIN_EMAILS") or "").strip()
    if not raw:
        return set()
    return {x.strip().lower() for x in raw.split(",") if x.strip()}


def get_session_email(request: Request) -> str | None:
    """Email from the admin (GitHub OAuth) session cookie, or None."""
    payload = _load_timed(
        request.cookies.get(ADMIN_SESSION_COOKIE),
        salt=_ADMIN_SESSION_SALT,
        max_age=ADMIN_SESSION_MAX_AGE,
    )
    email = str((payload or {}).get("email") or "").strip().lower()
    return email or None


def get_user_session_email(request: Request) -> str | None:
    """Email from the user session cookie (signature and age checked; the
    password version is checked against the user row in deps.require_user)."""
    payload = load_user_session(request)
    return payload["email"] if payload else None


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    rounds = 210_000
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        rounds,
    )
    return f"pbkdf2_sha256${rounds}${salt}${dk.hex()}"


_DUMMY_HASH = None


def verify_password_or_dummy(password: str, stored: str | None) -> bool:
    """verify_password that spends the same time when the account does not exist,
    so login response time does not reveal which emails are registered."""
    global _DUMMY_HASH
    if stored:
        return verify_password(password, stored)
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password(secrets.token_urlsafe(16))
    verify_password(password, _DUMMY_HASH)
    return False


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, rounds_raw, salt, digest_hex = stored.split("$", 3)
    except ValueError:
        return False
    if algo != "pbkdf2_sha256":
        return False
    try:
        rounds = int(rounds_raw)
    except ValueError:
        return False
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        rounds,
    )
    return hmac.compare_digest(dk.hex(), digest_hex)


def unauthorized(detail: str = "Unauthorized") -> HTTPException:
    return HTTPException(status_code=401, detail=detail)


def forbidden(detail: str = "Forbidden") -> HTTPException:
    return HTTPException(status_code=403, detail=detail)
