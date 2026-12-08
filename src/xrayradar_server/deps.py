from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import (
    forbidden,
    get_session_email,
    load_user_session,
    parse_admin_allowlist,
    password_version,
    unauthorized,
)
from .db import get_db
from .models import Token, TokenProjectAccess, TokenProjectEnvironmentAccess, User

EMAIL_VERIFICATION_REQUIRED_DETAIL = "Email verification required for this action."


def _is_session_admin(request: Request) -> bool:
    email = get_session_email(request)
    if not email:
        return False
    allowlist = parse_admin_allowlist()
    return bool(allowlist) and email in allowlist


def _session_user(request: Request, db: Session) -> User | None:
    """User for a valid session cookie. Sessions issued before the user's last
    password change/reset no longer match and are rejected."""
    session = load_user_session(request)
    if session is None:
        return None
    row = db.execute(select(User).where(User.email == session["email"])).scalars().first()
    if row is None or session["pv"] != password_version(row.password_hash):
        return None
    return row


def require_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    row = _session_user(request, db)
    if row is None:
        raise unauthorized("Not logged in")
    return row


def get_optional_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User | None:
    """Return current user if logged in, else None. Does not raise 401."""
    return _session_user(request, db)


def require_verified_user(user: User = Depends(require_user)) -> User:
    """Require the user to have a verified email for sensitive actions."""
    if not user.email_verified:
        raise HTTPException(
            status_code=403,
            detail=EMAIL_VERIFICATION_REQUIRED_DETAIL,
        )
    return user


def require_pro_user(user: User = Depends(require_user)) -> User:
    """Require the user to have a Teams or Teams Pro plan (for team/members features)."""
    if user.plan not in ("Teams", "Teams Pro"):
        raise HTTPException(
            status_code=403,
            detail="Teams plan required for team access.",
        )
    return user


def get_current_token(
    db: Session = Depends(get_db),
    x_xrayradar_token: str | None = Header(
        default=None, alias="X-Xrayradar-Token"),
) -> Token:
    token_value = (x_xrayradar_token or "").strip()
    if not token_value:
        raise unauthorized("Missing token")

    q = select(Token).where(Token.token == token_value)
    row = db.execute(q).scalars().first()
    if row is None:
        raise unauthorized("Invalid token")
    if row.revoked_at is not None:
        raise unauthorized("Token revoked")
    return row


def require_project_access(
    project_id: int,
    environment: str | None = None,
    db: Session = Depends(get_db),
    token: Token = Depends(get_current_token),
) -> Token:
    if token.is_admin:
        return token

    q = (
        select(TokenProjectAccess)
        .where(TokenProjectAccess.token_id == token.id)
        .where(TokenProjectAccess.project_id == project_id)
        .where(TokenProjectAccess.revoked_at.is_(None))
    )
    access = db.execute(q).scalars().first()
    if access is None:
        raise forbidden("Token has no access to this project")
    env = (environment or "").strip()
    if env:
        env_access = (
            db.execute(
                select(TokenProjectEnvironmentAccess).where(
                    TokenProjectEnvironmentAccess.token_id == token.id,
                    TokenProjectEnvironmentAccess.project_id == project_id,
                    TokenProjectEnvironmentAccess.revoked_at.is_(None),
                )
            )
            .scalars()
            .all()
        )
        # No env rows means unrestricted token for that project.
        if env_access and env not in {r.environment for r in env_access}:
            raise forbidden("Token has no access to this environment")
    return token


def require_admin(
    request: Request,
    db: Session = Depends(get_db),
    x_xrayradar_token: str | None = Header(
        default=None, alias="X-Xrayradar-Token"),
) -> Token:
    if _is_session_admin(request):
        email = get_session_email(request) or "admin"
        # bandit: token is intentionally empty for session-admin (not a secret)
        return Token(name=email, token="", is_admin=True)  # nosec B106

    token = get_current_token(db=db, x_xrayradar_token=x_xrayradar_token)
    if token.is_admin:
        return token
    raise forbidden("Admin privileges required")


def admin_me(request: Request) -> dict:
    if not _is_session_admin(request):
        raise unauthorized("Not logged in")
    return {"email": get_session_email(request)}


def authorize_ingest_for_project(
    *,
    project_id: int,
    environment: str | None = None,
    db: Session,
    x_xrayradar_token: str | None,
) -> None:
    token = get_current_token(db=db, x_xrayradar_token=x_xrayradar_token)
    require_project_access(
        project_id=project_id,
        environment=environment,
        db=db,
        token=token,
    )


def health() -> dict:
    return {
        "status": "ok",
        "auth_required": True,
    }
