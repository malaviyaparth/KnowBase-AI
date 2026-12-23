from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core import config
from app.core.constants import RegistrationStatus, RoleEnum
from app.core.security import create_access_token, hash_password
from app.database.session import get_db
from app.main import application
from app.models.company_registration_request import CompanyRegistrationRequest
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.registration_document import RegistrationDocument
from app.models.user import User
from app.services import company_request_service
from tests.sqlite_db import create_sqlite_session_factory

VALID_PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"


@pytest.fixture()
def req_env(tmp_path, monkeypatch):
    upload_dir = tmp_path / "registrations"
    monkeypatch.setattr(config, "REGISTRATION_UPLOAD_DIR", upload_dir)
    monkeypatch.setattr(company_request_service, "_redis_client", lambda: None)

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
        company_user = User(
            username="owner1",
            email="owner1@existing.com",
            full_name="Owner One",
            password_hash=hash_password("OwnerPass1!"),
            role_id=None,
            is_active=True,
        )
        existing_org = Organization(name="Existing Corp", code="existing-corp")
        db.add_all([superadmin, admin, company_user, existing_org])
        db.flush()
        db.add(
            Membership(
                user_id=company_user.id,
                organization_id=existing_org.id,
                role_id=RoleEnum.COMPANY_OWNER,
                is_active=True,
            )
        )
        db.commit()
        yield db, SessionFactory, upload_dir, superadmin, admin, company_user, existing_org
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(req_env):
    _, SessionFactory, *_ = req_env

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


def _submit(client: TestClient, *, company_name="Acme AI", email="Founder@Acme.com", files=None):
    if files is None:
        files = [("documents", ("../../secret/incorporation.pdf", VALID_PDF, "application/pdf"))]
    return client.post(
        "/api/company-requests",
        data={
            "owner_name": "Jane Founder",
            "email": email,
            "phone": "+1-555-0100",
            "company_name": company_name,
        },
        files=files,
    )


def test_public_submit_stores_pdfs_with_random_names_and_sanitized_metadata(client, req_env):
    db, _, upload_dir, *_ = req_env
    resp = _submit(client)
    assert resp.status_code == 201
    body = resp.json()
    assert body["company_name"] == "Acme AI"
    assert body["email"] == "founder@acme.com"
    assert body["status"] == "pending"
    assert len(body["documents"]) == 1
    assert body["documents"][0]["original_name"] == "incorporation.pdf"
    assert "stored_path" not in body["documents"][0]

    doc = db.scalar(select(RegistrationDocument))
    assert doc is not None
    assert doc.original_name == "incorporation.pdf"
    assert "incorporation" not in doc.stored_path
    stored_file = (upload_dir / doc.stored_path).resolve()
    assert stored_file.is_relative_to(upload_dir.resolve())
    assert stored_file.is_file()
    assert stored_file.read_bytes() == VALID_PDF


def test_rejects_fake_pdfs_wrong_extension_oversized_and_bad_count(client, req_env):
    _, _, upload_dir, *_ = req_env

    # Fake PDF (HTML/text renamed to .pdf)
    fake_pdf = _submit(
        client,
        company_name="Fake PDF Corp",
        files=[("documents", ("fake.pdf", b"<html>not a pdf</html>", "application/pdf"))],
    )
    assert fake_pdf.status_code == 422

    # Wrong extension with %PDF- magic bytes
    wrong_ext = _submit(
        client,
        company_name="Wrong Ext Corp",
        files=[("documents", ("doc.txt", VALID_PDF, "text/plain"))],
    )
    assert wrong_ext.status_code == 422

    # Oversized (> 10 MB)
    oversized_bytes = VALID_PDF + (b"0" * (10 * 1024 * 1024 + 1))
    oversized = _submit(
        client,
        company_name="Big PDF Corp",
        files=[("documents", ("huge.pdf", oversized_bytes, "application/pdf"))],
    )
    assert oversized.status_code == 413

    # More than 5 files
    six_files = [("documents", (f"doc{i}.pdf", VALID_PDF, "application/pdf")) for i in range(6)]
    too_many = _submit(client, company_name="Six PDFs Corp", files=six_files)
    assert too_many.status_code == 422

    # Nothing saved on disk
    assert not upload_dir.exists() or list(upload_dir.rglob("*")) == []


def test_cleans_up_uploaded_files_if_db_commit_fails(client, req_env, monkeypatch):
    _, _, upload_dir, *_ = req_env

    def failing_commit(self):
        raise RuntimeError("Simulated DB failure")

    monkeypatch.setattr("sqlalchemy.orm.Session.commit", failing_commit)
    resp = _submit(client, company_name="Cleanup Corp")
    assert resp.status_code == 500
    assert list(upload_dir.rglob("*.pdf")) == []


def test_rejects_duplicate_company_names_and_platform_email_but_allows_rejected_retry(client, req_env):
    db, *_ = req_env

    # 1. Company already registered in organizations
    assert _submit(client, company_name="existing corp").status_code == 409

    # 2. Platform account email rejected
    assert _submit(client, company_name="New Co 1", email="ADMIN1@KnowBase.ai").status_code == 409

    # 3. Existing company user email is allowed (multi-company support)
    ok_multi = _submit(client, company_name="New Co 1", email="owner1@existing.com")
    assert ok_multi.status_code == 201

    # 4. Open (pending) request blocks duplicate company name (case-insensitive)
    assert _submit(client, company_name="new co 1", email="other@newco.com").status_code == 409

    # 5. Approved request also blocks duplicate company name
    req = db.get(CompanyRegistrationRequest, UUID(ok_multi.json()["id"]))
    req.status = RegistrationStatus.APPROVED.value
    db.commit()
    assert _submit(client, company_name="NEW CO 1", email="other@newco.com").status_code == 409

    # 6. Rejected request allows resubmission for the same company name
    req.status = RegistrationStatus.REJECTED.value
    db.commit()
    assert _submit(client, company_name="New Co 1", email="other@newco.com").status_code == 201


def test_redis_rate_limit_3_submissions_per_ip_per_hour(client, req_env, monkeypatch):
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

    monkeypatch.setattr(company_request_service, "_redis_client", lambda: FakeRedis())

    for idx in range(3):
        resp = _submit(client, company_name=f"Rate Co {idx}", email=f"u{idx}@rate.com")
        assert resp.status_code == 201

    fourth = _submit(client, company_name="Rate Co 3", email="u3@rate.com")
    assert fourth.status_code == 429
    assert "Retry-After" in fourth.headers


def test_admin_and_superadmin_can_list_get_and_download_while_other_roles_forbidden(client, req_env):
    _, _, _, superadmin, admin, company_user, existing_org = req_env

    # Submit two requests publicly
    r1 = _submit(client, company_name="Alpha Onboarding", email="alpha@onboarding.com")
    r2 = _submit(client, company_name="Beta Onboarding", email="beta@onboarding.com")
    assert r1.status_code == 201
    assert r2.status_code == 201

    req1_id = r1.json()["id"]
    doc1_id = r1.json()["documents"][0]["id"]

    # Unauthenticated -> 401
    assert client.get("/api/admin/company-requests").status_code == 401
    assert client.get(f"/api/admin/company-requests/{req1_id}").status_code == 401
    assert client.get(f"/api/admin/company-requests/{req1_id}/documents/{doc1_id}").status_code == 401

    # Company user -> 403
    company_token, _ = create_access_token(company_user, organization_id=existing_org.id)
    company_headers = {"Authorization": f"Bearer {company_token}"}
    assert client.get("/api/admin/company-requests", headers=company_headers).status_code == 403
    assert client.get(f"/api/admin/company-requests/{req1_id}", headers=company_headers).status_code == 403
    assert (
        client.get(
            f"/api/admin/company-requests/{req1_id}/documents/{doc1_id}",
            headers=company_headers,
        ).status_code
        == 403
    )

    # Admin & SuperAdmin can list (filter + search + pagination), get detail, and download PDF
    admin_token, _ = create_access_token(admin)
    sa_token, _ = create_access_token(superadmin)
    for tok in (admin_token, sa_token):
        headers = {"Authorization": f"Bearer {tok}"}

        list_resp = client.get(
            "/api/admin/company-requests?status=pending&search=alpha&page=1&page_size=10",
            headers=headers,
        )
        assert list_resp.status_code == 200
        assert list_resp.json()["total"] == 1
        assert list_resp.json()["items"][0]["id"] == req1_id

        detail_resp = client.get(f"/api/admin/company-requests/{req1_id}", headers=headers)
        assert detail_resp.status_code == 200
        assert detail_resp.json()["company_name"] == "Alpha Onboarding"

        dl_resp = client.get(
            f"/api/admin/company-requests/{req1_id}/documents/{doc1_id}",
            headers=headers,
        )
        assert dl_resp.status_code == 200
        assert dl_resp.headers["content-type"] == "application/pdf"
        assert dl_resp.content == VALID_PDF

        assert client.get(f"/api/admin/company-requests/{uuid4()}", headers=headers).status_code == 404
        assert (
            client.get(
                f"/api/admin/company-requests/{req1_id}/documents/{uuid4()}",
                headers=headers,
            ).status_code
            == 404
        )
