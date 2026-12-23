from datetime import datetime, timezone
from types import SimpleNamespace
from urllib.parse import urlparse

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.constants import ActionTokenPurpose, RoleEnum
from app.core.security import create_access_token, hash_password, verify_password
from app.database.session import get_db
from app.main import application
from app.models.action_token import ActionToken
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.user import User
from app.services import auth_service, email_service, token_service
from tests.sqlite_db import create_sqlite_session_factory


def _extract_token(payload: email_service.EmailPayload) -> str:
    for line in payload.text_body.splitlines():
        if "#token=" in line:
            return urlparse(line.strip()).fragment.split("token=", 1)[1]
    raise AssertionError("Reset token not found in email")


@pytest.fixture()
def reset_env(monkeypatch):
    console = email_service.ConsoleEmailBackend()
    monkeypatch.setattr(email_service, "get_email_backend", lambda: console)
    monkeypatch.setattr(auth_service, "_redis_client", lambda: None)

    engine, SessionFactory = create_sqlite_session_factory()
    db = SessionFactory()
    try:
        org = Organization(name="Reset Corp", code="reset-corp", is_active=True)
        db.add(org)
        db.flush()

        active_user = User(
            username="alice_reset",
            email="alice@reset.com",
            full_name="Alice Reset",
            password_hash=hash_password("OldPass1!"),
            role_id=None,
            token_version=0,
            is_active=True,
        )
        inactive_user = User(
            username="inactive_reset",
            email="inactive@reset.com",
            full_name="Inactive User",
            password_hash=hash_password("OldPass1!"),
            role_id=RoleEnum.ADMIN,
            is_active=False,
        )
        db.add_all([active_user, inactive_user])
        db.flush()
        db.add(
            Membership(
                user_id=active_user.id,
                organization_id=org.id,
                role_id=RoleEnum.COMPANY_OWNER,
                is_active=True,
            )
        )
        db.commit()
        yield db, SessionFactory, console, active_user, inactive_user, org
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(reset_env):
    _, SessionFactory, *_ = reset_env

    def _override_get_db():
        session = SessionFactory()
        try:
            yield session
        except Exception:
            session.rollback()
            raise
        finally:
            session.close()

    application.dependency_overrides[get_db] = _override_get_db
    try:
        yield TestClient(application, raise_server_exceptions=False)
    finally:
        application.dependency_overrides.clear()


def test_forgot_password_unknown_and_known_emails_are_indistinguishable(client, reset_env):
    db, _, console, active_user, _, _ = reset_env

    unknown_resp = client.post("/api/auth/forgot-password", json={"email": "nobody@unknown.com"})
    inactive_resp = client.post("/api/auth/forgot-password", json={"email": "inactive@reset.com"})
    known_resp = client.post("/api/auth/forgot-password", json={"email": "ALICE@Reset.com"})

    assert unknown_resp.status_code == 200
    assert inactive_resp.status_code == 200
    assert known_resp.status_code == 200
    assert unknown_resp.json() == inactive_resp.json() == known_resp.json()

    # Only the active known user gets a 1-hour password_reset token and email
    assert len(console.sent_messages) == 1
    assert console.sent_messages[0].to_email == "alice@reset.com"
    assert "1 hours" in console.sent_messages[0].text_body

    tokens = db.scalars(select(ActionToken)).all()
    assert len(tokens) == 1
    assert tokens[0].purpose == ActionTokenPurpose.PASSWORD_RESET.value
    assert tokens[0].user_id == active_user.id
    created = tokens[0].created_at.replace(tzinfo=timezone.utc) if tokens[0].created_at.tzinfo is None else tokens[0].created_at
    expires = tokens[0].expires_at.replace(tzinfo=timezone.utc) if tokens[0].expires_at.tzinfo is None else tokens[0].expires_at
    delta_seconds = (expires - created).total_seconds()
    assert 3500 <= delta_seconds <= 3700


def test_forgot_password_rate_limit_3_per_hour_per_ip_and_email(reset_env, monkeypatch):
    db, _, _, _, _, _ = reset_env
    counts: dict[str, int] = {}

    class FakeRedis:
        def get(self, key):
            return str(counts[key]) if key in counts else None

        def incr(self, key):
            counts[key] = counts.get(key, 0) + 1
            return counts[key]

        def expire(self, key, seconds):
            assert seconds == 3600
            return True

        def ttl(self, key):
            return 3600

    monkeypatch.setattr(auth_service, "_redis_client", lambda: FakeRedis())

    from fastapi import BackgroundTasks, HTTPException

    # 1. Per-IP limit (3 different emails from same IP -> 4th blocked with 429)
    req_same_ip = SimpleNamespace(client=SimpleNamespace(host="10.0.0.1"))
    for i in range(3):
        auth_service.forgot_password(db, f"user{i}@example.com", req_same_ip, BackgroundTasks())
    with pytest.raises(HTTPException) as exc_ip:
        auth_service.forgot_password(db, "user3@example.com", req_same_ip, BackgroundTasks())
    assert exc_ip.value.status_code == 429

    # 2. Per-email limit (same email from 3 different IPs -> 4th blocked with 429)
    for i in range(3):
        req = SimpleNamespace(client=SimpleNamespace(host=f"10.0.1.{i}"))
        auth_service.forgot_password(db, "target@example.com", req, BackgroundTasks())
    with pytest.raises(HTTPException) as exc_email:
        auth_service.forgot_password(
            db,
            "TARGET@example.com",
            SimpleNamespace(client=SimpleNamespace(host="10.0.1.99")),
            BackgroundTasks(),
        )
    assert exc_email.value.status_code == 429


def test_reset_password_invalidates_old_tokens_and_consumes_reset_token(client, reset_env):
    db, _, console, active_user, _, org = reset_env

    # User logs in before password reset
    old_login = client.post("/api/auth/login", json={"identifier": "alice_reset", "password": "OldPass1!"})
    assert old_login.status_code == 200
    old_access_token = old_login.json()["access_token"]
    old_headers = {"Authorization": f"Bearer {old_access_token}"}
    assert client.get("/api/auth/me", headers=old_headers).status_code == 200

    # Request password reset
    assert client.post("/api/auth/forgot-password", json={"email": "alice@reset.com"}).status_code == 200
    raw_reset_token = _extract_token(console.sent_messages[0])

    # Weak new password fails 422 and rolls back token consumption
    weak_resp = client.post(
        "/api/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "weak"},
    )
    assert weak_resp.status_code == 422

    # Valid reset succeeds, updates hash, increments token_version, consumes token
    reset_resp = client.post(
        "/api/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "NewStrongPass2@"},
    )
    assert reset_resp.status_code == 200

    db.expire_all()
    refreshed = db.get(User, active_user.id)
    assert refreshed.token_version == 1
    assert verify_password("NewStrongPass2@", refreshed.password_hash)

    # Old access token fails immediately after reset
    assert client.get("/api/auth/me", headers=old_headers).status_code == 401
    assert client.get("/api/departments", headers=old_headers).status_code == 401

    # Reusing the reset token fails
    reuse_resp = client.post(
        "/api/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "AnotherStrongPass3#"},
    )
    assert reuse_resp.status_code == 400
    assert reuse_resp.json() == {"detail": token_service.INVALID_TOKEN_MESSAGE}

    # Old password fails; new password logs in cleanly
    assert client.post("/api/auth/login", json={"identifier": "alice_reset", "password": "OldPass1!"}).status_code == 401
    new_login = client.post("/api/auth/login", json={"identifier": "alice_reset", "password": "NewStrongPass2@"})
    assert new_login.status_code == 200
    new_headers = {"Authorization": f"Bearer {new_login.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=new_headers).status_code == 200


def test_reset_password_rejects_non_reset_token_purpose_without_consuming_it(client, reset_env):
    db, *_ = reset_env
    invite_tok, raw_invite = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email="invited@knowbase.ai",
        role_id=RoleEnum.ADMIN,
        commit=True,
    )

    resp = client.post(
        "/api/auth/reset-password",
        json={"token": raw_invite, "new_password": "NewStrongPass2@"},
    )
    assert resp.status_code == 400
    assert resp.json() == {"detail": token_service.INVALID_TOKEN_MESSAGE}

    db.expire_all()
    assert db.get(ActionToken, invite_tok.id).used_at is None
