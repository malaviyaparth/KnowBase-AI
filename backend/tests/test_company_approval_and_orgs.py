from urllib.parse import urlparse
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core import config
from app.core.constants import RegistrationStatus, RoleEnum
from app.core.security import create_access_token, hash_password
from app.database.session import get_db
from app.main import application
from app.models.company_registration_request import CompanyRegistrationRequest
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.user import User
from app.services import auth_service, company_request_service, email_service
from tests.sqlite_db import create_sqlite_session_factory

VALID_PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"


def _extract_token(payload: email_service.EmailPayload) -> str:
    for line in payload.text_body.splitlines():
        if "#token=" in line:
            return urlparse(line.strip()).fragment.split("token=", 1)[1]
    raise AssertionError("Activation token not found in email")


@pytest.fixture()
def workflow_env(tmp_path, monkeypatch):
    upload_dir = tmp_path / "registrations"
    console = email_service.ConsoleEmailBackend()
    monkeypatch.setattr(config, "REGISTRATION_UPLOAD_DIR", upload_dir)
    monkeypatch.setattr(email_service, "get_email_backend", lambda: console)
    monkeypatch.setattr(company_request_service, "_redis_client", lambda: None)
    monkeypatch.setattr(auth_service, "_redis_client", lambda: None)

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
        admin = User(
            username="admin1",
            email="admin1@knowbase.ai",
            full_name="Admin One",
            password_hash=hash_password("AdminPass1!"),
            role_id=RoleEnum.ADMIN,
            is_active=True,
        )
        db.add_all([superadmin, admin])
        db.commit()
        yield db, SessionFactory, upload_dir, console, superadmin, admin
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(workflow_env):
    _, SessionFactory, *_ = workflow_env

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


def _submit_request(client: TestClient, *, company_name: str, email: str, owner_name: str = "Owner Name"):
    resp = client.post(
        "/api/company-requests",
        data={
            "owner_name": owner_name,
            "email": email,
            "phone": "+1-555-0199",
            "company_name": company_name,
        },
        files=[("documents", ("reg.pdf", VALID_PDF, "application/pdf"))],
    )
    assert resp.status_code == 201
    return resp.json()


def test_approve_double_approval_409_and_creates_no_org_or_user_until_activation(client, workflow_env):
    db, _, _, console, _, admin = workflow_env
    admin_tok, _ = create_access_token(admin)
    admin_headers = {"Authorization": f"Bearer {admin_tok}"}

    req = _submit_request(client, company_name="Nova AI!", email="founder@nova.ai", owner_name="Nova Founder")
    req_id = req["id"]

    # Approve -> pending -> approved, email sent, NO org or user created yet
    app_resp = client.post(f"/api/admin/company-requests/{req_id}/approve", headers=admin_headers)
    assert app_resp.status_code == 200
    assert app_resp.json()["status"] == "approved"
    assert app_resp.json()["organization_id"] is None

    db.expire_all()
    assert db.scalar(select(func.count()).select_from(Organization)) == 0
    assert db.scalar(select(User).where(User.email == "founder@nova.ai")) is None
    assert len(console.sent_messages) == 1
    assert console.sent_messages[0].purpose == "owner_activation"

    # Double approval -> 409
    assert client.post(f"/api/admin/company-requests/{req_id}/approve", headers=admin_headers).status_code == 409
    # Rejecting an approved request -> 409
    assert (
        client.post(
            f"/api/admin/company-requests/{req_id}/reject",
            json={"reason": "Too late"},
            headers=admin_headers,
        ).status_code
        == 409
    )

    # Resend activation -> revokes previous token, sends fresh token
    resend_resp = client.post(f"/api/admin/company-requests/{req_id}/resend-activation", headers=admin_headers)
    assert resend_resp.status_code == 200
    assert len(console.sent_messages) == 2

    old_tok = _extract_token(console.sent_messages[0])
    new_tok = _extract_token(console.sent_messages[1])
    assert client.post("/api/activation/validate", json={"token": old_tok}).status_code == 400

    # Complete activation -> creates org (slug "nova-ai"), user, CompanyOwner membership, sets request activated
    comp_resp = client.post(
        "/api/activation/complete",
        json={"token": new_tok, "username": "novafounder", "password": "StrongPassword1!"},
    )
    assert comp_resp.status_code == 200

    db.expire_all()
    org = db.scalar(select(Organization).where(Organization.name == "Nova AI!"))
    assert org is not None
    assert org.code == "nova-ai"
    assert org.is_active is True

    owner = db.scalar(select(User).where(User.email == "founder@nova.ai"))
    assert owner is not None
    assert owner.role_id is None
    assert org.created_by == owner.id

    membership = db.scalar(
        select(Membership).where(Membership.user_id == owner.id, Membership.organization_id == org.id)
    )
    assert membership is not None
    assert membership.role_id == RoleEnum.COMPANY_OWNER.value

    refreshed_req = db.get(CompanyRegistrationRequest, UUID(req_id))
    assert refreshed_req.status == RegistrationStatus.ACTIVATED.value
    assert refreshed_req.organization_id == org.id

    # Resend on activated request -> 409
    assert client.post(f"/api/admin/company-requests/{req_id}/resend-activation", headers=admin_headers).status_code == 409


def test_reject_deletes_files_emails_reason_and_keeps_record(client, workflow_env):
    db, _, upload_dir, console, superadmin, _ = workflow_env
    sa_tok, _ = create_access_token(superadmin)
    sa_headers = {"Authorization": f"Bearer {sa_tok}"}

    req = _submit_request(client, company_name="Reject Corp", email="owner@reject.com")
    req_id = req["id"]
    doc_id = req["documents"][0]["id"]
    assert len(list(upload_dir.rglob("*.pdf"))) == 1

    rej_resp = client.post(
        f"/api/admin/company-requests/{req_id}/reject",
        json={"reason": "Missing signature on <certificate>"},
        headers=sa_headers,
    )
    assert rej_resp.status_code == 200
    assert rej_resp.json()["status"] == "rejected"
    assert rej_resp.json()["rejection_reason"] == "Missing signature on <certificate>"

    # Files deleted from disk, record kept
    assert list(upload_dir.rglob("*.pdf")) == []
    db.expire_all()
    kept = db.get(CompanyRegistrationRequest, UUID(req_id))
    assert kept is not None and kept.status == "rejected"
    assert client.get(f"/api/admin/company-requests/{req_id}/documents/{doc_id}", headers=sa_headers).status_code == 404

    # Rejection email sent with escaped HTML
    assert len(console.sent_messages) == 1
    mail = console.sent_messages[0]
    assert mail.to_email == "owner@reject.com"
    assert "Missing signature on <certificate>" in mail.text_body
    assert "Missing signature on &lt;certificate&gt;" in mail.html_body

    # Double rejection or resend on rejected -> 409
    assert (
        client.post(
            f"/api/admin/company-requests/{req_id}/reject",
            json={"reason": "Again"},
            headers=sa_headers,
        ).status_code
        == 409
    )
    assert client.post(f"/api/admin/company-requests/{req_id}/resend-activation", headers=sa_headers).status_code == 409


def test_existing_user_can_own_new_company_with_current_password_and_unique_slug(client, workflow_env):
    db, _, _, console, _, admin = workflow_env
    admin_tok, _ = create_access_token(admin)
    admin_headers = {"Authorization": f"Bearer {admin_tok}"}

    # 1. Activate first company ("Acme-Tech")
    req1 = _submit_request(client, company_name="Acme-Tech", email="serial@founder.com", owner_name="Serial Founder")
    assert client.post(f"/api/admin/company-requests/{req1['id']}/approve", headers=admin_headers).status_code == 200
    tok1 = _extract_token(console.sent_messages[0])
    assert (
        client.post(
            "/api/activation/complete",
            json={"token": tok1, "username": "serialfounder", "password": "SerialPassword1!"},
        ).status_code
        == 200
    )

    # 2. Same user registers second company ("Acme Tech!") -> colliding slug becomes "acme-tech-2"
    req2 = _submit_request(client, company_name="Acme Tech!", email="serial@founder.com", owner_name="Serial Founder")
    assert client.post(f"/api/admin/company-requests/{req2['id']}/approve", headers=admin_headers).status_code == 200
    tok2 = _extract_token(console.sent_messages[1])

    # Wrong current password fails and rolls back (no org2 created, token still usable)
    bad = client.post(
        "/api/activation/complete",
        json={"token": tok2, "password": "WrongPassword1!"},
    )
    assert bad.status_code == 401
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(Organization)) == 1

    # Current password succeeds, creates no new user, creates org2 with slug "acme-tech-2" and CompanyOwner membership
    ok = client.post(
        "/api/activation/complete",
        json={"token": tok2, "password": "SerialPassword1!"},
    )
    assert ok.status_code == 200

    db.expire_all()
    assert db.scalar(select(func.count()).select_from(User).where(User.email == "serial@founder.com")) == 1
    org1 = db.scalar(select(Organization).where(Organization.name == "Acme-Tech"))
    org2 = db.scalar(select(Organization).where(Organization.name == "Acme Tech!"))
    assert org1.code == "acme-tech"
    assert org2.code == "acme-tech-2"
    memberships = db.scalars(select(Membership).where(Membership.user_id == UUID(ok.json()["user_id"]))).all()
    assert len(memberships) == 2
    assert all(m.role_id == RoleEnum.COMPANY_OWNER.value for m in memberships)


def test_organization_list_and_deactivation_blocks_access_immediately(client, workflow_env):
    db, _, _, console, superadmin, admin = workflow_env
    admin_tok, _ = create_access_token(admin)
    sa_tok, _ = create_access_token(superadmin)
    admin_headers = {"Authorization": f"Bearer {admin_tok}"}
    sa_headers = {"Authorization": f"Bearer {sa_tok}"}

    req = _submit_request(client, company_name="Shield Corp", email="shield@corp.com", owner_name="Shield Owner")
    assert client.post(f"/api/admin/company-requests/{req['id']}/approve", headers=admin_headers).status_code == 200
    tok = _extract_token(console.sent_messages[0])
    assert (
        client.post(
            "/api/activation/complete",
            json={"token": tok, "username": "shieldowner", "password": "ShieldPassword1!"},
        ).status_code
        == 200
    )

    # Owner logs in and obtains company-scoped JWT
    login_resp = client.post("/api/auth/login", json={"identifier": "shieldowner", "password": "ShieldPassword1!"})
    assert login_resp.status_code == 200
    owner_token = login_resp.json()["access_token"]
    owner_headers = {"Authorization": f"Bearer {owner_token}"}

    # Company users cannot access admin organization or approval endpoints
    assert client.get("/api/admin/organizations", headers=owner_headers).status_code == 403
    assert client.post(f"/api/admin/company-requests/{req['id']}/approve", headers=owner_headers).status_code == 403

    # Admin lists organizations
    orgs_resp = client.get("/api/admin/organizations?search=shield&is_active=true", headers=admin_headers)
    assert orgs_resp.status_code == 200
    assert orgs_resp.json()["total"] == 1
    org_id = orgs_resp.json()["items"][0]["id"]

    # Owner can access company-scoped route while active
    assert client.get("/_test-auth-probe/company-owner", headers=owner_headers).status_code == 200

    # SuperAdmin/Admin deactivates company -> existing JWT is blocked immediately (403)
    deact = client.patch(
        f"/api/admin/organizations/{org_id}/status",
        json={"is_active": False},
        headers=sa_headers,
    )
    assert deact.status_code == 200
    assert deact.json()["is_active"] is False

    assert client.get("/_test-auth-probe/company-owner", headers=owner_headers).status_code == 403
    assert client.post("/api/auth/login", json={"identifier": "shieldowner", "password": "ShieldPassword1!"}).status_code == 401

    # Reactivating restores access
    react = client.patch(
        f"/api/admin/organizations/{org_id}/status",
        json={"is_active": True},
        headers=admin_headers,
    )
    assert react.status_code == 200
    assert react.json()["is_active"] is True
    assert client.get("/_test-auth-probe/company-owner", headers=owner_headers).status_code == 200
