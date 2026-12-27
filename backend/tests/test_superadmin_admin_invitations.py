from datetime import datetime, timezone
from urllib.parse import urlparse

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.constants import ActionTokenPurpose, RoleEnum
from app.core.security import create_access_token, hash_password, verify_password
from app.database.session import get_db
from app.main import application
from app.models.action_token import ActionToken
from app.models.organization import Organization
from app.models.user import User
from app.services import email_service
from tests.sqlite_db import create_sqlite_session_factory


def _extract_token_from_email(payload: email_service.EmailPayload) -> str:
    for line in payload.text_body.splitlines():
        if "#token=" in line:
            return urlparse(line.strip()).fragment.split("token=", 1)[1]
    raise AssertionError("Activation token not found in email body")


@pytest.fixture()
def admin_env(monkeypatch):
    console = email_service.ConsoleEmailBackend()
    monkeypatch.setattr(email_service, "get_email_backend", lambda: console)

    engine, SessionFactory = create_sqlite_session_factory()
    db = SessionFactory()
    try:
        superadmin = User(
            username="superadmin",
            email="superadmin@knowbase.ai",
            full_name="Super Admin",
            password_hash=hash_password("SuperPass1!"),
            role_id=RoleEnum.SUPER_ADMIN,
            is_active=True,
        )
        existing_admin = User(
            username="existing_admin",
            email="existing_admin@knowbase.ai",
            full_name="Existing Admin",
            password_hash=hash_password("AdminPass1!"),
            role_id=RoleEnum.ADMIN,
            is_active=True,
        )
        company_user = User(
            username="company_user",
            email="company@acme.com",
            full_name="Company User",
            password_hash=hash_password("CompanyPass1!"),
            role_id=None,
            is_active=True,
        )
        db.add_all([superadmin, existing_admin, company_user])
        db.commit()
        yield db, SessionFactory, console, superadmin, existing_admin, company_user
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(admin_env):
    _, SessionFactory, *_ = admin_env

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


def test_post_superadmin_admins_password_endpoint_removed(client, admin_env):
    _, _, _, superadmin, _, _ = admin_env
    sa_token, _ = create_access_token(superadmin)
    resp = client.post(
        "/api/superadmin/admins/",
        json={"username": "x", "email": "x@y.com", "full_name": "X", "password": "StrongPassword1!"},
        headers={"Authorization": f"Bearer {sa_token}"},
    )
    assert resp.status_code == 405


def test_only_superadmin_can_manage_admin_invitations(client, admin_env):
    _, _, _, superadmin, existing_admin, company_user = admin_env
    sa_token, _ = create_access_token(superadmin)
    admin_token, _ = create_access_token(existing_admin)
    org = Organization(name="Org", code="org")
    # Also test company user token
    company_token, _ = create_access_token(company_user, organization_id=org.id)

    # Unauthenticated -> 401
    assert client.post("/api/superadmin/admins/invitations", json={"email": "new@knowbase.ai"}).status_code == 401
    assert client.get("/api/superadmin/admins/invitations").status_code == 401

    # Admin and company user -> 403
    for tok in (admin_token, company_token):
        headers = {"Authorization": f"Bearer {tok}"}
        assert client.post("/api/superadmin/admins/invitations", json={"email": "new@knowbase.ai"}, headers=headers).status_code == 403
        assert client.get("/api/superadmin/admins/invitations", headers=headers).status_code == 403

    # SuperAdmin -> 201
    sa_headers = {"Authorization": f"Bearer {sa_token}"}
    resp = client.post("/api/superadmin/admins/invitations", json={"email": "new@knowbase.ai"}, headers=sa_headers)
    assert resp.status_code == 201
    inv_id = resp.json()["id"]

    assert client.post(f"/api/superadmin/admins/invitations/{inv_id}/resend", headers={"Authorization": f"Bearer {admin_token}"}).status_code == 403
    assert client.delete(f"/api/superadmin/admins/invitations/{inv_id}", headers={"Authorization": f"Bearer {admin_token}"}).status_code == 403


def test_invite_admin_creates_no_user_until_activation_and_keeps_admin_crud(client, admin_env):
    db, _, console, superadmin, _, _ = admin_env
    sa_token, _ = create_access_token(superadmin)
    sa_headers = {"Authorization": f"Bearer {sa_token}"}

    initial_user_count = db.scalar(select(func.count()).select_from(User))

    # 1. Invite new admin
    inv_resp = client.post(
        "/api/superadmin/admins/invitations",
        json={"email": "Invited.Admin@KnowBase.ai"},
        headers=sa_headers,
    )
    assert inv_resp.status_code == 201
    inv_data = inv_resp.json()
    assert inv_data["email"] == "invited.admin@knowbase.ai"
    assert inv_data["status"] == "pending"
    assert inv_data["role_id"] == RoleEnum.ADMIN.value

    # No User row created before activation
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(User)) == initial_user_count
    assert db.scalar(select(User).where(User.email == "invited.admin@knowbase.ai")) is None

    # List invitations works (not shadowed by GET /{id})
    list_inv = client.get("/api/superadmin/admins/invitations?status=pending", headers=sa_headers)
    assert list_inv.status_code == 200
    assert list_inv.json()["total"] == 1
    assert list_inv.json()["items"][0]["id"] == inv_data["id"]

    assert len(console.sent_messages) == 1
    raw_token = _extract_token_from_email(console.sent_messages[0])

    # 2. Complete activation with username, full_name, password
    comp_resp = client.post(
        "/api/activation/complete",
        json={
            "token": raw_token,
            "username": "InvitedAdmin",
            "full_name": "Invited Admin",
            "password": "AdminPassword1!",
        },
    )
    assert comp_resp.status_code == 200

    db.expire_all()
    new_admin = db.scalar(select(User).where(User.email == "invited.admin@knowbase.ai"))
    assert new_admin is not None
    assert new_admin.username == "invitedadmin"
    assert new_admin.full_name == "Invited Admin"
    assert new_admin.role_id == RoleEnum.ADMIN.value
    assert verify_password("AdminPassword1!", new_admin.password_hash)

    # Invitation now reports status=used
    used_list = client.get("/api/superadmin/admins/invitations?status=used", headers=sa_headers)
    assert used_list.status_code == 200
    assert used_list.json()["total"] == 1

    # 3. Existing list, get, status, and soft delete endpoints still work
    admins_list = client.get("/api/superadmin/admins/", headers=sa_headers)
    assert admins_list.status_code == 200
    assert admins_list.json()["total"] == 2

    get_resp = client.get(f"/api/superadmin/admins/{new_admin.id}", headers=sa_headers)
    assert get_resp.status_code == 200
    assert get_resp.json()["username"] == "invitedadmin"

    patch_resp = client.patch(
        f"/api/superadmin/admins/{new_admin.id}/status",
        json={"is_active": False},
        headers=sa_headers,
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["is_active"] is False

    del_resp = client.delete(f"/api/superadmin/admins/{new_admin.id}", headers=sa_headers)
    assert del_resp.status_code == 204
    assert client.get(f"/api/superadmin/admins/{new_admin.id}", headers=sa_headers).status_code == 404


def test_invite_409_when_email_belongs_to_any_account(client, admin_env):
    db, _, _, superadmin, _, _ = admin_env
    sa_token, _ = create_access_token(superadmin)
    sa_headers = {"Authorization": f"Bearer {sa_token}"}

    # Existing platform admin email
    assert (
        client.post(
            "/api/superadmin/admins/invitations",
            json={"email": "EXISTING_ADMIN@KnowBase.ai"},
            headers=sa_headers,
        ).status_code
        == 409
    )

    # Existing company user email
    assert (
        client.post(
            "/api/superadmin/admins/invitations",
            json={"email": "company@acme.com"},
            headers=sa_headers,
        ).status_code
        == 409
    )

    # Existing soft-deleted user email
    deleted_u = User(
        username="deleted_u",
        email="deleted@knowbase.ai",
        full_name="Deleted",
        password_hash=hash_password("DelPass1!"),
        role_id=None,
        is_active=False,
        deleted_at=datetime.now(timezone.utc),
    )
    db.add(deleted_u)
    db.commit()

    assert (
        client.post(
            "/api/superadmin/admins/invitations",
            json={"email": "deleted@knowbase.ai"},
            headers=sa_headers,
        ).status_code
        == 409
    )


def test_admin_invite_handler_returns_409_if_email_registered_after_invite(client, admin_env):
    db, _, console, superadmin, _, _ = admin_env
    sa_token, _ = create_access_token(superadmin)
    sa_headers = {"Authorization": f"Bearer {sa_token}"}

    inv_resp = client.post(
        "/api/superadmin/admins/invitations",
        json={"email": "race_email@knowbase.ai"},
        headers=sa_headers,
    )
    assert inv_resp.status_code == 201
    raw_token = _extract_token_from_email(console.sent_messages[0])

    # Account gets created in the meantime
    db.add(
        User(
            username="raced_user",
            email="race_email@knowbase.ai",
            full_name="Raced User",
            password_hash=hash_password("RacePass1!"),
            role_id=None,
            is_active=True,
        )
    )
    db.commit()

    comp_resp = client.post(
        "/api/activation/complete",
        json={
            "token": raw_token,
            "username": "new_admin_name",
            "full_name": "New Admin",
            "password": "AdminPassword1!",
        },
    )
    assert comp_resp.status_code == 409


def test_resend_and_revoke_admin_invitations(client, admin_env):
    db, _, console, superadmin, _, _ = admin_env
    sa_token, _ = create_access_token(superadmin)
    sa_headers = {"Authorization": f"Bearer {sa_token}"}

    inv_resp = client.post(
        "/api/superadmin/admins/invitations",
        json={"email": "resend@knowbase.ai"},
        headers=sa_headers,
    )
    assert inv_resp.status_code == 201
    inv1_id = inv_resp.json()["id"]
    raw_token_1 = _extract_token_from_email(console.sent_messages[0])

    # Resend -> revokes inv1 and issues inv2
    resend_resp = client.post(f"/api/superadmin/admins/invitations/{inv1_id}/resend", headers=sa_headers)
    assert resend_resp.status_code == 200
    inv2_id = resend_resp.json()["id"]
    assert inv2_id != inv1_id
    raw_token_2 = _extract_token_from_email(console.sent_messages[1])

    # Old token fails validation; new token succeeds
    assert client.post("/api/activation/validate", json={"token": raw_token_1}).status_code == 400
    assert client.post("/api/activation/validate", json={"token": raw_token_2}).status_code == 200

    # Revoke inv2 via DELETE
    del_resp = client.delete(f"/api/superadmin/admins/invitations/{inv2_id}", headers=sa_headers)
    assert del_resp.status_code == 204
    assert client.post("/api/activation/validate", json={"token": raw_token_2}).status_code == 400

    # Non-admin-invite token ID returns 404 on resend/revoke
    other_tok = ActionToken(
        purpose=ActionTokenPurpose.PASSWORD_RESET.value,
        email="other@knowbase.ai",
        token_hash="f" * 64,
        expires_at=datetime.now(timezone.utc),
    )
    db.add(other_tok)
    db.commit()
    assert client.post(f"/api/superadmin/admins/invitations/{other_tok.id}/resend", headers=sa_headers).status_code == 404
    assert client.delete(f"/api/superadmin/admins/invitations/{other_tok.id}", headers=sa_headers).status_code == 404


def test_admin_invitation_delivery_failure_returns_502_and_rolls_back(client, admin_env, monkeypatch):
    db, _, console, superadmin, _, _ = admin_env
    sa_token, _ = create_access_token(superadmin)
    sa_headers = {"Authorization": f"Bearer {sa_token}"}

    # First create a working pending invitation so we can also test resend rollback.
    ok_resp = client.post(
        "/api/superadmin/admins/invitations",
        json={"email": "pending_before_fail@knowbase.ai"},
        headers=sa_headers,
    )
    assert ok_resp.status_code == 201
    existing_inv_id = ok_resp.json()["id"]
    existing_raw_token = _extract_token_from_email(console.sent_messages[0])

    class BrokenBackend:
        def send(self, payload):
            raise ConnectionError("SMTP connection failed")

    monkeypatch.setattr(email_service, "get_email_backend", lambda: BrokenBackend())

    # Create fails with 502 and leaves no pending invitation in DB.
    fail_create = client.post(
        "/api/superadmin/admins/invitations",
        json={"email": "unsent_admin@knowbase.ai"},
        headers=sa_headers,
    )
    assert fail_create.status_code == 502
    assert "Unable to send invitation email" in fail_create.json()["detail"]
    db.expire_all()
    assert db.scalar(select(ActionToken).where(ActionToken.email == "unsent_admin@knowbase.ai")) is None

    # Resend fails with 502 and leaves the original invitation pending & valid.
    fail_resend = client.post(
        f"/api/superadmin/admins/invitations/{existing_inv_id}/resend",
        headers=sa_headers,
    )
    assert fail_resend.status_code == 502
    db.expire_all()
    tokens_for_existing = db.scalars(
        select(ActionToken).where(ActionToken.email == "pending_before_fail@knowbase.ai")
    ).all()
    assert len(tokens_for_existing) == 1
    assert tokens_for_existing[0].revoked_at is None
    assert client.post("/api/activation/validate", json={"token": existing_raw_token}).status_code == 200
