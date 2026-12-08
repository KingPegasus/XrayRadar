"""Regression tests for the 1.0.0 security fixes."""

from datetime import datetime, timezone
import uuid

import pytest
from sqlalchemy import select

import xrayradar_server.models as models


_ip = [0]


def _fresh_ip() -> dict:
    """Unique client IP per auth call so rate-limit state from other tests doesn't apply."""
    _ip[0] += 1
    return {"X-Forwarded-For": f"10.9.{_ip[0] // 250}.{_ip[0] % 250 + 1}"}


def _db():
    import xrayradar_server.db as dbmod

    return dbmod.SessionLocal()


def test_user_session_cannot_be_replayed_as_admin_session(app_and_client_with_user, monkeypatch):
    """A user session for an allowlisted email must not unlock the admin UI/API."""
    mainmod, client, user = app_and_client_with_user
    monkeypatch.setenv("XRAYRADAR_ADMIN_EMAILS", user["email"])
    user_cookie = client.cookies.get("xrayradar_user_session")
    assert user_cookie

    client.cookies.set("xrayradar_session", user_cookie)
    assert client.get("/api/admin/me").status_code == 401
    assert client.get("/admin").status_code == 401
    assert client.get("/api/admin/users").status_code in (401, 403)


def test_admin_session_cookie_still_works(app_and_client_with_user, monkeypatch):
    from xrayradar_server.auth import make_admin_session_cookie

    _, client, _ = app_and_client_with_user
    monkeypatch.setenv("XRAYRADAR_ADMIN_EMAILS", "boss@example.com")
    client.cookies.set("xrayradar_session", make_admin_session_cookie("boss@example.com"))
    r = client.get("/api/admin/me")
    assert r.status_code == 200
    assert r.json()["email"] == "boss@example.com"


def test_expired_user_session_is_rejected(app_and_client_with_user, monkeypatch):
    import xrayradar_server.auth as auth

    _, client, _ = app_and_client_with_user
    assert client.get("/api/me").json() is not None
    monkeypatch.setattr(auth, "USER_SESSION_MAX_AGE", -1)
    assert client.get("/api/me").json() is None


def test_password_reset_invalidates_existing_sessions(app_and_client_with_user):
    from xrayradar_server.auth import hash_password

    _, client, user = app_and_client_with_user
    assert client.get("/api/user/projects").status_code == 200

    db = _db()
    try:
        u = db.get(models.User, user["id"])
        u.password_hash = hash_password("a-brand-new-password")
        db.commit()
    finally:
        db.close()

    assert client.get("/api/user/projects").status_code == 401
    r = client.post("/auth/login", json={"email": user["email"], "password": "a-brand-new-password"}, headers=_fresh_ip())
    assert r.status_code == 200
    assert client.get("/api/user/projects").status_code == 200


def test_login_unknown_email_still_hashes(app_and_client_with_user, monkeypatch):
    """Unknown emails spend a password hash too, so timing doesn't reveal accounts."""
    import xrayradar_server.auth as auth

    _, client, _ = app_and_client_with_user
    calls = []
    real = auth.verify_password
    monkeypatch.setattr(auth, "verify_password", lambda p, s: calls.append(1) or real(p, s))
    r = client.post("/auth/login", json={"email": "nobody@example.com", "password": "whatever1"}, headers=_fresh_ip())
    assert r.status_code == 401
    assert calls


def test_admin_ui_escapes_email():
    from xrayradar_server.admin_ui import render_admin_ui

    body = render_admin_ui(email='<script>alert(1)</script>@x.com').body.decode()
    assert "<script>alert(1)</script>" not in body
    assert "&lt;script&gt;" in body


@pytest.mark.parametrize(
    "xff,hops,expected",
    [
        ("1.1.1.1, 9.9.9.9", "1", "9.9.9.9"),  # client-forged left entry ignored
        ("1.1.1.1, 8.8.8.8, 9.9.9.9", "2", "8.8.8.8"),
        ("9.9.9.9", "3", "9.9.9.9"),
        ("1.1.1.1", "0", "testclient"),
    ],
)
def test_client_ip_uses_trusted_proxy_hop(monkeypatch, xff, hops, expected):
    from starlette.requests import Request
    from xrayradar_server.rate_limit import get_client_ip

    monkeypatch.setenv("XRAYRADAR_TRUSTED_PROXY_HOPS", hops)
    req = Request({
        "type": "http",
        "headers": [(b"x-forwarded-for", xff.encode())],
        "client": ("testclient", 123),
    })
    assert get_client_ip(req) == expected


@pytest.mark.parametrize(
    "peer,expected",
    [
        ("8.8.4.4", "8.8.4.4"),  # public peer = no proxy: forged header ignored
        ("10.0.0.2", "9.9.9.9"),  # private-network proxy
        ("127.0.0.1", "9.9.9.9"),  # local proxy
    ],
)
def test_client_ip_ignores_forwarded_for_from_public_peer(monkeypatch, peer, expected):
    from starlette.requests import Request
    from xrayradar_server.rate_limit import get_client_ip

    monkeypatch.delenv("XRAYRADAR_TRUSTED_PROXY_HOPS", raising=False)
    req = Request({
        "type": "http",
        "headers": [(b"x-forwarded-for", b"1.1.1.1, 9.9.9.9")],
        "client": (peer, 123),
    })
    assert get_client_ip(req) == expected


def test_security_headers_present(app_and_client_with_user):
    _, client, _ = app_and_client_with_user
    r = client.get("/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert "frame-ancestors 'none'" in r.headers["Content-Security-Policy"]


def test_oversized_event_rejected(app_and_client_with_user, monkeypatch):
    _, client, _ = app_and_client_with_user
    monkeypatch.setenv("XRAYRADAR_MAX_EVENT_BYTES", "100")
    r = client.post(
        "/api/1/store/",
        content=b'{"message": "' + b"x" * 500 + b'"}',
        headers={"Content-Type": "application/json", "X-Xrayradar-Token": "admin"},
    )
    assert r.status_code == 413
    # CORS and security headers still apply, so browser SDKs can read the 413.
    assert r.headers.get("X-Content-Type-Options") == "nosniff"


def test_oversized_chunked_event_rejected(app_and_client_with_user, monkeypatch):
    """A body sent without Content-Length is still capped."""
    _, client, _ = app_and_client_with_user
    monkeypatch.setenv("XRAYRADAR_MAX_EVENT_BYTES", "100")

    def chunks():
        yield b'{"message": "'
        for _ in range(10):
            yield b"x" * 50
        yield b'"}'

    r = client.post(
        "/api/1/store/",
        content=chunks(),
        headers={"Content-Type": "application/json", "X-Xrayradar-Token": "admin", "Origin": "https://app.example"},
    )
    assert r.status_code == 413
    assert r.headers.get("access-control-allow-origin") == "*"


def test_small_chunked_event_reaches_the_app(app_and_client_with_user, monkeypatch):
    _, client, _ = app_and_client_with_user
    monkeypatch.setenv("XRAYRADAR_MAX_EVENT_BYTES", "1000")
    r = client.post(
        "/api/1/store/",
        content=iter([b'{"message": ', b'"hi"}']),
        headers={"Content-Type": "application/json", "X-Xrayradar-Token": "no-such-token"},
    )
    assert r.status_code == 401  # parsed and passed on to auth, not cut off


def test_oauth_callback_non_ascii_state_is_400(app_and_client_with_user):
    from xrayradar_server.auth import make_oauth_state_cookie

    _, client, _ = app_and_client_with_user
    client.cookies.set("xrayradar_oauth_state", make_oauth_state_cookie("expected"))
    r = client.get("/auth/github/callback", params={"code": "x", "state": "été"})
    assert r.status_code == 400


def test_accepting_invite_verifies_email(app_and_client_with_user):
    _, client, user = app_and_client_with_user
    db = _db()
    try:
        u = db.get(models.User, user["id"])
        u.email_verified = False
        owner = models.User(email="owner-inv@example.com", password_hash="x", plan="Teams", email_verified=True)
        db.add(owner)
        db.commit()
        project = models.Project(name="Inv", owner_user_id=owner.id)
        db.add(project)
        db.commit()
        db.add(models.TeamInvite(
            inviter_user_id=owner.id, email=user["email"], token="invite-token-verify-123",
            project_ids=[project.id],
            expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + __import__("datetime").timedelta(days=1),
        ))
        db.commit()
    finally:
        db.close()

    r = client.post("/api/user/team/invites/accept", json={"token": "invite-token-verify-123"})
    assert r.status_code == 204
    db = _db()
    try:
        assert db.get(models.User, user["id"]).email_verified is True
    finally:
        db.close()


def _make_restricted_member(owner_id: int):
    """Project owned by owner_id with a verified member limited to 'staging'.
    Returns (project_id, member_email, prod_event_id)."""
    db = _db()
    try:
        owner = db.get(models.User, owner_id)
        owner.plan = "Teams"
        member = models.User(
            email="member@example.com",
            password_hash=__import__("xrayradar_server.auth", fromlist=["x"]).hash_password("password123"),
            plan="Free",
            email_verified=True,
        )
        project = models.Project(name="P", owner_user_id=owner_id)
        db.add_all([member, project])
        db.commit()
        db.add(models.ProjectMember(project_id=project.id, user_id=member.id))
        db.add(models.ProjectMemberEnvironment(project_id=project.id, user_id=member.id, environment="staging"))
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        prod = models.Event(
            id=uuid.uuid4(), project_id=project.id, timestamp=now, level="error",
            message="secret prod failure", environment="production", fingerprint="fp-prod", payload={},
        )
        stg = models.Event(
            id=uuid.uuid4(), project_id=project.id, timestamp=now, level="error",
            message="staging failure", environment="staging", fingerprint="fp-stg", payload={},
        )
        db.add_all([prod, stg])
        db.commit()
        return project.id, member.email, str(prod.id), str(stg.id)
    finally:
        db.close()


def test_restricted_member_cannot_read_other_env_event_or_dashboard(app_and_client_with_user):
    _, client, user = app_and_client_with_user
    pid, member_email, prod_id, stg_id = _make_restricted_member(user["id"])

    client.cookies.clear()
    r = client.post("/auth/login", json={"email": member_email, "password": "password123"}, headers=_fresh_ip())
    assert r.status_code == 200

    assert client.get(f"/api/user/projects/{pid}/events/{prod_id}").status_code == 404
    assert client.get(f"/api/user/projects/{pid}/events/{stg_id}").status_code == 200

    stats = client.get("/api/user/dashboard/stats").json()
    messages = [e["message"] for e in stats["top_5_errors"]]
    assert "secret prod failure" not in messages
    assert "staging failure" in messages
    assert stats["totals"]["last_24h"] == 1


def test_cannot_add_unverified_user_as_member(app_and_client_with_user):
    from xrayradar_server.auth import hash_password

    _, client, user = app_and_client_with_user
    db = _db()
    try:
        db.get(models.User, user["id"]).plan = "Teams"
        db.add(models.User(email="squatter@example.com", password_hash=hash_password("password123"),
                           plan="Free", email_verified=False))
        db.commit()
    finally:
        db.close()
    pid = client.post("/api/user/projects", json={"name": "P"}).json()["id"]
    r = client.post(f"/api/user/projects/{pid}/members", json={"email": "squatter@example.com"})
    assert r.status_code == 400
    assert "verified" in r.json()["detail"]


def test_bulk_status_new_issue_does_not_crash(app_and_client_with_user):
    """Reopening a never-seen fingerprint used to hit an unbound prev_status."""
    _, client, _ = app_and_client_with_user
    pid = client.post("/api/user/projects", json={"name": "P"}).json()["id"]
    r = client.post(
        f"/api/user/projects/{pid}/issues/bulk-status",
        json={"fingerprints": ["a", "b"], "status": "open"},
    )
    assert r.status_code == 200
    assert r.json() == {"updated": 2}


def test_bulk_status_rejects_oversized_input(app_and_client_with_user):
    _, client, _ = app_and_client_with_user
    pid = client.post("/api/user/projects", json={"name": "P"}).json()["id"]
    r = client.post(
        f"/api/user/projects/{pid}/issues/bulk-status",
        json={"fingerprints": ["x" * 65], "status": "open"},
    )
    assert r.status_code == 422
    r = client.post(
        f"/api/user/projects/{pid}/issues/bulk-status",
        json={"fingerprints": [str(i) for i in range(501)], "status": "open"},
    )
    assert r.status_code == 422
