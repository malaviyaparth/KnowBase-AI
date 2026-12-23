from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.constants import ActionTokenPurpose, RegistrationStatus, RoleEnum
from app.core.security import hash_password, verify_password
from app.database.session import get_db
from app.main import application
from app.models.action_token import ActionToken
from app.models.company_registration_request import CompanyRegistrationRequest
from app.models.department import Department
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.user import User
from app.schemas.activation import ActivationCompleteRequest
from app.services import activation_service, token_service
from tests.sqlite_db import create_sqlite_session_factory


@pytest.fixture()
def sqlite_db():
    engine, SessionFactory = create_sqlite_session_factory()
    db = SessionFactory()
    try:
        yield db, SessionFactory
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(sqlite_db):
    _, SessionFactory = sqlite_db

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


def test_token_create_hashes_and_revokes_prior_same_target(sqlite_db):
    db, _ = sqlite_db
    org1 = Organization(name="Org One", code="org-one")
    org2 = Organization(name="Org Two", code="org-two")
    db.add_all([org1, org2])
    db.flush()

    tok1, raw1 = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email="Alice@Acme.com",
        role_id=RoleEnum.MANAGER,
        organization_id=org1.id,
    )
    tok_other_org, raw_other_org = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email="alice@acme.com",
        role_id=RoleEnum.HR,
        organization_id=org2.id,
    )
    tok_other_purpose, raw_other_purpose = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.PASSWORD_RESET,
        email="alice@acme.com",
    )

    assert raw1 not in tok1.token_hash
    assert tok1.token_hash == token_service.hash_token(raw1)
    assert tok1.email == "alice@acme.com"

    # Re-issuing for same email + purpose + org1 revokes tok1 only
    tok2, raw2 = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email="ALICE@acme.com",
        role_id=RoleEnum.MANAGER,
        organization_id=org1.id,
        commit=True,
    )
    db.refresh(tok1)
    db.refresh(tok_other_org)
    db.refresh(tok_other_purpose)

    assert tok1.revoked_at is not None
    assert tok2.revoked_at is None
    assert tok_other_org.revoked_at is None
    assert tok_other_purpose.revoked_at is None
    assert token_service.validate_token(db, raw2).id == tok2.id
    assert token_service.validate_token(db, raw_other_org).id == tok_other_org.id
    assert token_service.validate_token(db, raw_other_purpose).id == tok_other_purpose.id


def test_validate_rejects_expired_used_revoked_and_unknown_with_same_generic_message(client, sqlite_db):
    db, _ = sqlite_db
    _, raw_expired = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email="expired@knowbase.ai",
        role_id=RoleEnum.ADMIN,
        expire_hours=-1,
    )
    tok_used, raw_used = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email="used@knowbase.ai",
        role_id=RoleEnum.ADMIN,
    )
    tok_used.used_at = datetime.now(timezone.utc)

    tok_revoked, raw_revoked = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email="revoked@knowbase.ai",
        role_id=RoleEnum.ADMIN,
    )
    token_service.revoke_token(db, tok_revoked.id)
    db.commit()

    for bad_token in (raw_expired, raw_used, raw_revoked, "completely-unknown-token-value"):
        resp_val = client.post("/api/activation/validate", json={"token": bad_token})
        assert resp_val.status_code == 400
        assert resp_val.json() == {"detail": token_service.INVALID_TOKEN_MESSAGE}

        resp_comp = client.post(
            "/api/activation/complete",
            json={"token": bad_token, "username": "u1", "full_name": "U1", "password": "StrongPassword1!"},
        )
        assert resp_comp.status_code == 400
        assert resp_comp.json() == {"detail": token_service.INVALID_TOKEN_MESSAGE}


def test_resend_token_revokes_previous_and_blocks_used_token(sqlite_db):
    db, _ = sqlite_db
    tok1, _ = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email="admin@knowbase.ai",
        full_name="Admin Person",
        role_id=RoleEnum.ADMIN,
        commit=True,
    )
    tok2, raw2 = token_service.resend_token(db, token_id=tok1.id, commit=True)
    db.refresh(tok1)
    assert tok1.revoked_at is not None
    assert tok2.id != tok1.id
    assert token_service.validate_token(db, raw2).email == "admin@knowbase.ai"

    tok2.used_at = datetime.now(timezone.utc)
    db.commit()
    with pytest.raises(Exception) as exc:
        token_service.resend_token(db, token_id=tok2.id)
    assert exc.value.status_code == 409


def test_admin_invite_validate_and_complete_creates_admin_and_blocks_reuse(client, sqlite_db):
    db, _ = sqlite_db
    _, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email="NewAdmin@KnowBase.ai",
        full_name="New Admin",
        role_id=RoleEnum.ADMIN,
        commit=True,
    )

    val_resp = client.post("/api/activation/validate", json={"token": raw_token})
    assert val_resp.status_code == 200
    assert val_resp.json() == {
        "purpose": "admin_invite",
        "email": "newadmin@knowbase.ai",
        "full_name": "New Admin",
        "company": None,
        "role": "Admin",
        "account_exists": False,
    }

    comp_resp = client.post(
        "/api/activation/complete",
        json={
            "token": raw_token,
            "username": "NewAdminUser",
            "password": "StrongPassword1!",
        },
    )
    assert comp_resp.status_code == 200
    body = comp_resp.json()
    assert body["email"] == "newadmin@knowbase.ai"
    assert body["username"] == "newadminuser"

    db.expire_all()
    created_user = db.scalar(select(User).where(User.email == "newadmin@knowbase.ai"))
    assert created_user is not None
    assert created_user.role_id == RoleEnum.ADMIN.value
    assert verify_password("StrongPassword1!", created_user.password_hash)

    # Second use must fail with generic invalid/expired error
    reuse_resp = client.post(
        "/api/activation/complete",
        json={
            "token": raw_token,
            "username": "anothername",
            "password": "StrongPassword1!",
        },
    )
    assert reuse_resp.status_code == 400
    assert reuse_resp.json() == {"detail": token_service.INVALID_TOKEN_MESSAGE}


def test_owner_activation_creates_user_membership_and_marks_request_activated(client, sqlite_db):
    db, _ = sqlite_db
    org = Organization(name="Acme Corp", code="acme-corp")
    db.add(org)
    db.flush()

    req = CompanyRegistrationRequest(
        company_name="Acme Corp",
        owner_name="Alice Owner",
        email="alice@acme.com",
        status=RegistrationStatus.APPROVED.value,
        organization_id=org.id,
    )
    db.add(req)
    db.flush()

    _, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.OWNER_ACTIVATION,
        email="alice@acme.com",
        full_name="Alice Owner",
        role_id=RoleEnum.COMPANY_OWNER,
        organization_id=org.id,
        registration_request_id=req.id,
        commit=True,
    )

    val_resp = client.post("/api/activation/validate", json={"token": raw_token})
    assert val_resp.status_code == 200
    assert val_resp.json()["company"] == "Acme Corp"
    assert val_resp.json()["role"] == "CompanyOwner"
    assert val_resp.json()["account_exists"] is False

    comp_resp = client.post(
        "/api/activation/complete",
        json={
            "token": raw_token,
            "username": "alice_owner",
            "password": "OwnerPassword1!",
        },
    )
    assert comp_resp.status_code == 200

    db.expire_all()
    user = db.scalar(select(User).where(User.email == "alice@acme.com"))
    assert user is not None
    assert user.role_id is None
    membership = db.scalar(select(Membership).where(Membership.user_id == user.id))
    assert membership is not None
    assert membership.organization_id == org.id
    assert membership.role_id == RoleEnum.COMPANY_OWNER.value
    refreshed_req = db.get(CompanyRegistrationRequest, req.id)
    assert refreshed_req.status == RegistrationStatus.ACTIVATED.value


def test_existing_email_invite_verifies_password_and_rolls_back_on_failure(client, sqlite_db):
    db, _ = sqlite_db
    org1 = Organization(name="Org One", code="org-one")
    org2 = Organization(name="Org Two", code="org-two")
    db.add_all([org1, org2])
    db.flush()

    dept2 = Department(organization_id=org2.id, name="Engineering")
    db.add(dept2)
    db.flush()

    existing_user = User(
        username="shared_person",
        email="shared@example.com",
        full_name="Shared Person",
        password_hash=hash_password("CurrentPass1!"),
        role_id=None,
        is_active=True,
    )
    db.add(existing_user)
    db.flush()

    db.add(
        Membership(
            user_id=existing_user.id,
            organization_id=org1.id,
            role_id=RoleEnum.COMPANY_OWNER,
        )
    )
    _, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email="shared@example.com",
        full_name="Shared Person",
        role_id=RoleEnum.EMPLOYEE,
        organization_id=org2.id,
        department_id=dept2.id,
        commit=True,
    )

    val_resp = client.post("/api/activation/validate", json={"token": raw_token})
    assert val_resp.status_code == 200
    assert val_resp.json()["account_exists"] is True
    assert val_resp.json()["company"] == "Org Two"
    assert val_resp.json()["role"] == "Employee"

    # Wrong current password rolls back token consumption and creates no membership
    bad_resp = client.post(
        "/api/activation/complete",
        json={"token": raw_token, "password": "WrongPassword1!"},
    )
    assert bad_resp.status_code == 401
    db.expire_all()
    assert db.scalar(select(Membership).where(Membership.organization_id == org2.id)) is None

    # Correct current password succeeds, creates no second User, adds membership
    ok_resp = client.post(
        "/api/activation/complete",
        json={"token": raw_token, "password": "CurrentPass1!"},
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["user_id"] == str(existing_user.id)

    db.expire_all()
    assert db.scalar(select(func.count()).select_from(User)) == 1
    new_membership = db.scalar(
        select(Membership).where(
            Membership.user_id == existing_user.id,
            Membership.organization_id == org2.id,
        )
    )
    assert new_membership is not None
    assert new_membership.role_id == RoleEnum.EMPLOYEE.value
    assert new_membership.department_id == dept2.id


def test_platform_user_cannot_accept_company_membership_invite(client, sqlite_db):
    db, _ = sqlite_db
    org = Organization(name="Org One", code="org-one")
    db.add(org)
    db.flush()

    admin = User(
        username="platform_admin",
        email="admin@knowbase.ai",
        full_name="Platform Admin",
        password_hash=hash_password("AdminPass1!"),
        role_id=RoleEnum.ADMIN,
        is_active=True,
    )
    db.add(admin)
    _, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email="admin@knowbase.ai",
        role_id=RoleEnum.MANAGER,
        organization_id=org.id,
        commit=True,
    )

    resp = client.post(
        "/api/activation/complete",
        json={"token": raw_token, "password": "AdminPass1!"},
    )
    assert resp.status_code == 409
    db.expire_all()
    assert db.scalar(select(Membership)) is None


def test_password_reset_updates_hash_and_increments_token_version(client, sqlite_db):
    db, _ = sqlite_db
    user = User(
        username="reset_user",
        email="reset@knowbase.ai",
        full_name="Reset User",
        password_hash=hash_password("OldPass1!"),
        role_id=RoleEnum.ADMIN,
        token_version=0,
        is_active=True,
    )
    db.add(user)
    db.flush()

    _, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.PASSWORD_RESET,
        email="reset@knowbase.ai",
        user_id=user.id,
        commit=True,
    )

    resp = client.post(
        "/api/activation/complete",
        json={"token": raw_token, "password": "NewStrongPass2@"},
    )
    assert resp.status_code == 200

    db.expire_all()
    refreshed = db.get(User, user.id)
    assert refreshed.token_version == 1
    assert verify_password("NewStrongPass2@", refreshed.password_hash)


def test_purpose_handler_registry_is_pluggable(sqlite_db):
    db, _ = sqlite_db
    called = []

    class CustomHandler:
        def handle(self, session, token, payload, existing_user):
            called.append(token.email)
            u = User(
                username="custom_u",
                email=token.email,
                full_name="Custom",
                password_hash=hash_password(payload.password),
                role_id=RoleEnum.ADMIN,
            )
            session.add(u)
            session.flush()
            return u

    original = activation_service.get_purpose_handler(ActionTokenPurpose.ADMIN_INVITE)
    activation_service.register_purpose_handler(ActionTokenPurpose.ADMIN_INVITE, CustomHandler())
    try:
        _, raw_token = token_service.create_token(
            db,
            purpose=ActionTokenPurpose.ADMIN_INVITE,
            email="custom@knowbase.ai",
            role_id=RoleEnum.ADMIN,
            commit=True,
        )
        resp = activation_service.complete_activation(
            db,
            ActivationCompleteRequest(token=raw_token, password="CustomPassword1!"),
        )
        assert resp.username == "custom_u"
        assert called == ["custom@knowbase.ai"]
    finally:
        activation_service.register_purpose_handler(ActionTokenPurpose.ADMIN_INVITE, original)


def test_concurrent_token_consumption_allows_only_one_winner(tmp_path):
    db_file = tmp_path / "concurrent.db"
    engine, SessionFactory = create_sqlite_session_factory(db_path=db_file)
    try:
        with SessionFactory() as setup_db:
            _, raw_token = token_service.create_token(
                setup_db,
                purpose=ActionTokenPurpose.ADMIN_INVITE,
                email="race@knowbase.ai",
                full_name="Race User",
                role_id=RoleEnum.ADMIN,
                commit=True,
            )

        def worker(idx: int) -> int:
            with SessionFactory() as worker_db:
                try:
                    activation_service.complete_activation(
                        worker_db,
                        ActivationCompleteRequest(
                            token=raw_token,
                            username=f"race_user_{idx}",
                            password="RacePassword1!",
                        ),
                    )
                    return 200
                except Exception as exc:
                    return getattr(exc, "status_code", 500)

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(worker, range(4)))

        assert results.count(200) == 1
        assert results.count(400) == 3
        with SessionFactory() as check_db:
            assert check_db.scalar(select(func.count()).select_from(User)) == 1
    finally:
        engine.dispose()
