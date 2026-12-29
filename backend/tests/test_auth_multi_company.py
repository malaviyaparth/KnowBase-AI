from datetime import datetime, timedelta, timezone

import pytest
from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient

from app.core import config
from app.core.constants import RoleEnum
from app.core.deps import get_current_membership, require_company_roles, require_platform_roles
from app.core.security import decode_access_token, hash_password
from app.database.session import get_db
from app.main import application
from app.models.auth_session import AuthSession
from app.models.department import Department
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.user import User
from app.services import auth_service
from tests.sqlite_db import create_sqlite_session_factory

# Test-only routes attached dynamically for dependency verification
_probe_router = APIRouter(prefix="/_test-auth-probe")


@_probe_router.get("/company-any")
def _company_any(membership: Membership = Depends(get_current_membership)):
    return {"organization_id": str(membership.organization_id), "role": membership.role.name}


@_probe_router.get("/company-owner")
def _company_owner(membership: Membership = Depends(require_company_roles("CompanyOwner"))):
    return {"organization_id": str(membership.organization_id), "role": membership.role.name}


@_probe_router.get("/company-employee")
def _company_employee(membership: Membership = Depends(require_company_roles("Employee"))):
    return {"organization_id": str(membership.organization_id), "role": membership.role.name}


@_probe_router.get("/platform-admin")
def _platform_admin(user: User = Depends(require_platform_roles("SuperAdmin", "Admin"))):
    return {"user_id": str(user.id), "role": user.role.name}


application.include_router(_probe_router)


@pytest.fixture()
def auth_db(monkeypatch):
    monkeypatch.setattr(auth_service, "_redis_client", lambda: None)
    engine, SessionFactory = create_sqlite_session_factory()
    db = SessionFactory()
    try:
        yield db, SessionFactory
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(auth_db):
    _, SessionFactory = auth_db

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


def test_platform_user_login_and_me_and_change_password(client, auth_db):
    db, _ = auth_db
    admin = User(
        username="admin_one",
        email="admin_one@knowbase.ai",
        full_name="Admin One",
        password_hash=hash_password("AdminPass1!"),
        role_id=RoleEnum.ADMIN,
        is_active=True,
    )
    db.add(admin)
    db.commit()

    login_resp = client.post("/api/auth/login", json={"identifier": "Admin_One", "password": "AdminPass1!"})
    assert login_resp.status_code == 200
    body = login_resp.json()
    assert body["user"]["role"] == "Admin"
    assert body["memberships"] == []

    claims = decode_access_token(body["access_token"])
    assert claims["sub"] == str(admin.id)
    assert claims["ver"] == 0
    assert "org" not in claims

    headers = {"Authorization": f"Bearer {body['access_token']}"}
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    profile_resp = client.patch("/api/auth/me", json={"full_name": " Updated Admin "}, headers=headers)
    assert profile_resp.status_code == 200
    assert profile_resp.json()["full_name"] == "Updated Admin"
    assert profile_resp.json()["email"] == "admin_one@knowbase.ai"
    assert profile_resp.json()["username"] == "admin_one"
    assert client.get("/api/auth/me", headers=headers).json()["full_name"] == "Updated Admin"
    assert client.patch("/api/auth/me", json={"full_name": "   "}, headers=headers).status_code == 422
    assert client.patch(
        "/api/auth/me",
        json={"full_name": "Changed", "role": "SuperAdmin"},
        headers=headers,
    ).status_code == 422
    assert client.get("/_test-auth-probe/platform-admin", headers=headers).status_code == 200
    assert client.get("/_test-auth-probe/company-any", headers=headers).status_code == 403

    # Platform users cannot select a company
    org = Organization(name="Some Org", code="some-org")
    db.add(org)
    db.commit()
    assert client.post("/api/auth/select-company", json={"organization_id": str(org.id)}, headers=headers).status_code == 403

    # Changing password increments token_version and invalidates prior token
    cp_resp = client.post(
        "/api/auth/change-password",
        json={"current_password": "AdminPass1!", "new_password": "NewAdminPass2@"},
        headers=headers,
    )
    assert cp_resp.status_code == 200
    assert client.post("/api/auth/refresh").status_code == 401
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_profile_update_requires_authentication(client):
    response = client.patch("/api/auth/me", json={"full_name": "Updated Name"})
    assert response.status_code == 401


def test_single_membership_login_includes_org_claim(client, auth_db):
    db, _ = auth_db
    org = Organization(name="Solo Corp", code="solo-corp")
    db.add(org)
    db.flush()
    dept = Department(organization_id=org.id, name="Engineering")
    db.add(dept)
    db.flush()

    user = User(
        username="solo_emp",
        email="solo@acme.com",
        full_name="Solo Employee",
        password_hash=hash_password("SoloPass1!"),
        role_id=None,
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(
        Membership(
            user_id=user.id,
            organization_id=org.id,
            role_id=RoleEnum.EMPLOYEE,
            department_id=dept.id,
            is_active=True,
        )
    )
    db.commit()

    resp = client.post("/api/auth/login", json={"identifier": "solo@acme.com", "password": "SoloPass1!"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["user"]["role"] is None
    assert body["memberships"] == [
        {
            "organization_id": str(org.id),
            "name": "Solo Corp",
            "role": "Employee",
            "department_id": str(dept.id),
        }
    ]
    claims = decode_access_token(body["access_token"])
    assert claims["org"] == str(org.id)

    headers = {"Authorization": f"Bearer {body['access_token']}"}
    probe = client.get("/_test-auth-probe/company-employee", headers=headers)
    assert probe.status_code == 200
    assert probe.json() == {"organization_id": str(org.id), "role": "Employee"}
    assert client.get("/_test-auth-probe/company-owner", headers=headers).status_code == 403
    assert client.get("/_test-auth-probe/platform-admin", headers=headers).status_code == 403


def test_two_company_user_gets_correct_role_per_company_and_cannot_access_other_company(client, auth_db):
    db, _ = auth_db
    org_a = Organization(name="Alpha Corp", code="alpha-corp")
    org_b = Organization(name="Beta Corp", code="beta-corp")
    org_c = Organization(name="Gamma Corp", code="gamma-corp")
    org_inactive = Organization(name="Dormant Corp", code="dormant-corp", is_active=False)
    db.add_all([org_a, org_b, org_c, org_inactive])
    db.flush()

    dept_b = Department(organization_id=org_b.id, name="Product")
    db.add(dept_b)
    db.flush()

    user = User(
        username="multi_user",
        email="multi@example.com",
        full_name="Multi User",
        password_hash=hash_password("MultiPass1!"),
        role_id=None,
        is_active=True,
    )
    db.add(user)
    db.flush()

    m_a = Membership(
        user_id=user.id,
        organization_id=org_a.id,
        role_id=RoleEnum.COMPANY_OWNER,
        department_id=None,
        is_active=True,
    )
    m_b = Membership(
        user_id=user.id,
        organization_id=org_b.id,
        role_id=RoleEnum.EMPLOYEE,
        department_id=dept_b.id,
        is_active=True,
    )
    # Inactive org membership should not be returned or selectable
    m_inactive = Membership(
        user_id=user.id,
        organization_id=org_inactive.id,
        role_id=RoleEnum.MANAGER,
        is_active=True,
    )
    db.add_all([m_a, m_b, m_inactive])
    db.commit()

    # 1. Login with 2 active memberships -> token has NO org claim until selected
    login_resp = client.post("/api/auth/login", json={"identifier": "multi@example.com", "password": "MultiPass1!"})
    assert login_resp.status_code == 200
    login_body = login_resp.json()
    assert len(login_body["memberships"]) == 2
    initial_token = login_body["access_token"]
    assert "org" not in decode_access_token(initial_token)

    initial_headers = {"Authorization": f"Bearer {initial_token}"}
    assert client.get("/api/auth/me", headers=initial_headers).status_code == 200
    assert client.get("/_test-auth-probe/company-any", headers=initial_headers).status_code == 403

    # 2. Cannot select a company they don't belong to or an inactive company
    assert (
        client.post(
            "/api/auth/select-company",
            json={"organization_id": str(org_c.id)},
            headers=initial_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/auth/select-company",
            json={"organization_id": str(org_inactive.id)},
            headers=initial_headers,
        ).status_code
        == 403
    )

    # 3. Select Alpha Corp -> CompanyOwner role
    sel_a = client.post(
        "/api/auth/select-company",
        json={"organization_id": str(org_a.id)},
        headers=initial_headers,
    )
    assert sel_a.status_code == 200
    token_a = sel_a.json()["access_token"]
    assert decode_access_token(token_a)["org"] == str(org_a.id)
    headers_a = {"Authorization": f"Bearer {token_a}"}
    assert client.get("/_test-auth-probe/company-owner", headers=headers_a).status_code == 200
    assert client.get("/_test-auth-probe/company-employee", headers=headers_a).status_code == 403

    # 4. Switch to Beta Corp using current token -> Employee role
    sel_b = client.post(
        "/api/auth/select-company",
        json={"organization_id": str(org_b.id)},
        headers=headers_a,
    )
    assert sel_b.status_code == 200
    token_b = sel_b.json()["access_token"]
    assert decode_access_token(token_b)["org"] == str(org_b.id)
    headers_b = {"Authorization": f"Bearer {token_b}"}
    assert client.get("/_test-auth-probe/company-employee", headers=headers_b).status_code == 200
    assert client.get("/_test-auth-probe/company-owner", headers=headers_b).status_code == 403

    refreshed = client.post("/api/auth/refresh")
    assert refreshed.status_code == 200
    assert refreshed.json()["selected_organization_id"] == str(org_b.id)
    restored = {"Authorization": "Bearer " + refreshed.json()["access_token"]}
    assert client.get("/_test-auth-probe/company-employee", headers=restored).status_code == 200
    assert client.get("/_test-auth-probe/company-owner", headers=restored).status_code == 403

    # 5. Live DB check on every request: deactivating membership revokes access immediately
    m_b.is_active = False
    db.commit()
    assert client.get("/_test-auth-probe/company-any", headers=headers_b).status_code == 403
    assert client.post("/api/auth/refresh").status_code == 401

    # 6. Company user can also change password and old tokens become invalid
    cp = client.post(
        "/api/auth/change-password",
        json={"current_password": "MultiPass1!", "new_password": "NewMultiPass2@"},
        headers=headers_a,
    )
    assert cp.status_code == 200
    assert client.get("/_test-auth-probe/company-owner", headers=headers_a).status_code == 401


def test_inactive_or_deleted_membership_blocks_login(client, auth_db):
    db, _ = auth_db
    org = Organization(name="Closed Org", code="closed-org")
    db.add(org)
    db.flush()

    user = User(
        username="locked_user",
        email="locked@example.com",
        full_name="Locked User",
        password_hash=hash_password("LockedPass1!"),
        role_id=None,
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(
        Membership(
            user_id=user.id,
            organization_id=org.id,
            role_id=RoleEnum.HR,
            is_active=True,
            deleted_at=datetime.now(timezone.utc),
        )
    )
    db.commit()

    resp = client.post("/api/auth/login", json={"identifier": "locked_user", "password": "LockedPass1!"})
    assert resp.status_code == 401
    assert resp.json() == {"detail": "Invalid credentials"}


def test_login_rate_limit_blocks_after_5_failures(client, auth_db, monkeypatch):
    store: dict[str, int] = {}

    class FakeRedis:
        def get(self, key):
            return str(store[key]) if key in store else None

        def incr(self, key):
            store[key] = store.get(key, 0) + 1
            return store[key]

        def expire(self, key, seconds):
            return True

        def ttl(self, key):
            return 60

        def delete(self, key):
            store.pop(key, None)

    monkeypatch.setattr(auth_service, "_redis_client", lambda: FakeRedis())

    for _ in range(4):
        resp = client.post("/api/auth/login", json={"identifier": "nobody", "password": "wrong"})
        assert resp.status_code == 401

    fifth = client.post("/api/auth/login", json={"identifier": "nobody", "password": "wrong"})
    assert fifth.status_code == 429
    assert "Retry-After" in fifth.headers


@pytest.fixture()
def credentials(auth_db):
    db, _ = auth_db
    db.add(User(username="browser", email="browser@example.com", full_name="Browser",
                password_hash=hash_password("BrowserPass1!"), role_id=RoleEnum.ADMIN, is_active=True))
    db.commit()
    return {"identifier": "browser", "password": "BrowserPass1!"}


def test_session_rotation_and_logout(client, credentials, auth_db):
    login = client.post("/api/auth/login", json=credentials)
    cookie = login.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Path=/api/auth" in cookie
    old = client.cookies["kb_refresh"]
    assert old not in login.text
    db, _ = auth_db
    assert db.query(AuthSession).one().refresh_hash != old
    for endpoint in ["login", "refresh", "logout"]:
        assert client.post("/api/auth/" + endpoint, json=credentials,
                           headers={"Origin": "https://untrusted.example"}).status_code == 403
    fresh = client.post("/api/auth/refresh")
    assert fresh.status_code == 200
    assert fresh.json()["access_token"] != login.json()["access_token"]
    current = client.cookies["kb_refresh"]
    assert current != old and current not in fresh.text
    assert client.post("/api/auth/refresh", headers={"Cookie": "kb_refresh=" + old}).status_code == 401
    headers = {"Authorization": "Bearer " + fresh.json()["access_token"]}
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    assert client.post("/api/auth/logout").status_code == 200
    assert "kb_refresh" not in client.cookies
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    assert client.post("/api/auth/refresh", headers={"Cookie": "kb_refresh=" + current}).status_code == 401


def test_independent_logins_and_logout_all(client, credentials):
    other = TestClient(application)
    client.post("/api/auth/login", json=credentials)
    second = other.post("/api/auth/login", json=credentials)
    headers = {"Authorization": "Bearer " + second.json()["access_token"]}
    client.post("/api/auth/logout")
    assert other.post("/api/auth/refresh").status_code == 200
    client.post("/api/auth/login", json=credentials)
    assert other.post("/api/auth/logout-all", headers=headers).status_code == 200
    assert client.post("/api/auth/refresh").status_code == 401
    assert other.get("/api/auth/me", headers=headers).status_code == 401


def test_secure_cookie_and_credentialed_cors(client, credentials, monkeypatch):
    monkeypatch.setattr(config, "COOKIE_SECURE", True)
    response = client.post("/api/auth/login", json=credentials, headers={"Origin": config.AUTH_ORIGIN})
    assert "Secure" in response.headers["set-cookie"]
    assert response.headers["access-control-allow-origin"] == config.AUTH_ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"
    assert response.headers["cache-control"] == "no-store"


def test_session_expiration(client, credentials, auth_db):
    client.post("/api/auth/login", json=credentials)
    db, _ = auth_db
    db.query(AuthSession).one().expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.commit()
    assert client.post("/api/auth/refresh").status_code == 401
