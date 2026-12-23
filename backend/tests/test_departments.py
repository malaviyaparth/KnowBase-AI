import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.constants import ActionTokenPurpose, RoleEnum
from app.core.security import create_access_token, hash_password
from app.database.session import get_db
from app.main import application
from app.models.department import Department
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.user import User
from app.services import token_service
from tests.sqlite_db import create_sqlite_session_factory


@pytest.fixture()
def dept_env():
    engine, SessionFactory = create_sqlite_session_factory()
    db = SessionFactory()
    try:
        org_a = Organization(name="Org Alpha", code="org-alpha", is_active=True)
        org_b = Organization(name="Org Beta", code="org-beta", is_active=True)
        db.add_all([org_a, org_b])
        db.flush()

        dept_a1 = Department(organization_id=org_a.id, name="Engineering", description="Eng team", is_active=True)
        dept_a2 = Department(organization_id=org_a.id, name="Finance", description="Fin team", is_active=True)
        dept_b1 = Department(organization_id=org_b.id, name="Operations", description="Ops team", is_active=True)
        db.add_all([dept_a1, dept_a2, dept_b1])
        db.flush()

        owner_a = User(username="owner_a", email="ownera@a.com", full_name="Owner A", password_hash=hash_password("Pass123!"), role_id=None)
        hr_a = User(username="hr_a", email="hra@a.com", full_name="HR A", password_hash=hash_password("Pass123!"), role_id=None)
        mgr_a = User(username="mgr_a", email="mgra@a.com", full_name="Mgr A", password_hash=hash_password("Pass123!"), role_id=None)
        emp_a = User(username="emp_a", email="empa@a.com", full_name="Emp A", password_hash=hash_password("Pass123!"), role_id=None)
        owner_b = User(username="owner_b", email="ownerb@b.com", full_name="Owner B", password_hash=hash_password("Pass123!"), role_id=None)
        admin = User(username="admin_p", email="admin@p.com", full_name="Admin P", password_hash=hash_password("Pass123!"), role_id=RoleEnum.ADMIN)
        db.add_all([owner_a, hr_a, mgr_a, emp_a, owner_b, admin])
        db.flush()

        db.add_all(
            [
                Membership(user_id=owner_a.id, organization_id=org_a.id, role_id=RoleEnum.COMPANY_OWNER),
                Membership(user_id=hr_a.id, organization_id=org_a.id, role_id=RoleEnum.HR),
                Membership(user_id=mgr_a.id, organization_id=org_a.id, role_id=RoleEnum.MANAGER, department_id=dept_a1.id),
                Membership(user_id=emp_a.id, organization_id=org_a.id, role_id=RoleEnum.EMPLOYEE, department_id=dept_a1.id),
                Membership(user_id=owner_b.id, organization_id=org_b.id, role_id=RoleEnum.COMPANY_OWNER),
            ]
        )
        db.commit()
        yield {
            "db": db,
            "SessionFactory": SessionFactory,
            "org_a": org_a,
            "org_b": org_b,
            "dept_a1": dept_a1,
            "dept_a2": dept_a2,
            "dept_b1": dept_b1,
            "owner_a": owner_a,
            "hr_a": hr_a,
            "mgr_a": mgr_a,
            "emp_a": emp_a,
            "owner_b": owner_b,
            "admin": admin,
        }
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(dept_env):
    SessionFactory = dept_env["SessionFactory"]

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


def _headers(user: User, org: Organization | None = None) -> dict[str, str]:
    tok, _ = create_access_token(user, organization_id=org.id if org else None)
    return {"Authorization": f"Bearer {tok}"}


def test_owner_and_hr_can_create_update_toggle_list_and_get(client, dept_env):
    org_a = dept_env["org_a"]
    org_b = dept_env["org_b"]
    owner_h = _headers(dept_env["owner_a"], org_a)
    hr_h = _headers(dept_env["hr_a"], org_a)
    owner_b_h = _headers(dept_env["owner_b"], org_b)

    # Owner creates department
    c1 = client.post("/api/departments", json={"name": "Legal", "description": "Legal dept"}, headers=owner_h)
    assert c1.status_code == 201
    legal_id = c1.json()["id"]
    assert c1.json()["organization_id"] == str(org_a.id)

    # Same name in another company succeeds
    c_other = client.post("/api/departments", json={"name": "Legal"}, headers=owner_b_h)
    assert c_other.status_code == 201
    assert c_other.json()["organization_id"] == str(org_b.id)

    # Duplicate name (case-insensitive) in same company -> 409
    assert client.post("/api/departments", json={"name": "legal"}, headers=hr_h).status_code == 409

    # HR updates department
    u1 = client.patch(
        f"/api/departments/{legal_id}",
        json={"name": "Legal & Compliance", "description": "Updated"},
        headers=hr_h,
    )
    assert u1.status_code == 200
    assert u1.json()["name"] == "Legal & Compliance"
    assert u1.json()["description"] == "Updated"

    # Updating to existing name in same org -> 409
    assert (
        client.patch(
            f"/api/departments/{legal_id}",
            json={"name": "engineering"},
            headers=hr_h,
        ).status_code
        == 409
    )

    # HR deactivates and Owner reactivates
    deact = client.patch(f"/api/departments/{legal_id}/status", json={"is_active": False}, headers=hr_h)
    assert deact.status_code == 200
    assert deact.json()["is_active"] is False

    react = client.patch(f"/api/departments/{legal_id}/status", json={"is_active": True}, headers=owner_h)
    assert react.status_code == 200
    assert react.json()["is_active"] is True

    # Owner and HR list and get
    list_resp = client.get("/api/departments?search=legal", headers=hr_h)
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 1
    assert client.get(f"/api/departments/{legal_id}", headers=owner_h).status_code == 200


def test_manager_sees_only_own_department_and_cannot_mutate(client, dept_env):
    org_a = dept_env["org_a"]
    dept_a1 = dept_env["dept_a1"]
    dept_a2 = dept_env["dept_a2"]
    mgr_h = _headers(dept_env["mgr_a"], org_a)

    # Manager list returns ONLY their own department (dept_a1)
    list_resp = client.get("/api/departments", headers=mgr_h)
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 1
    assert list_resp.json()["items"][0]["id"] == str(dept_a1.id)

    # Manager can get their own department
    assert client.get(f"/api/departments/{dept_a1.id}", headers=mgr_h).status_code == 200
    # Manager cannot get another department in the same company
    assert client.get(f"/api/departments/{dept_a2.id}", headers=mgr_h).status_code == 403

    # Manager cannot create, update, or toggle status
    assert client.post("/api/departments", json={"name": "Sales"}, headers=mgr_h).status_code == 403
    assert client.patch(f"/api/departments/{dept_a1.id}", json={"name": "Renamed"}, headers=mgr_h).status_code == 403
    assert client.patch(f"/api/departments/{dept_a1.id}/status", json={"is_active": False}, headers=mgr_h).status_code == 403


def test_employee_and_platform_roles_forbidden(client, dept_env):
    org_a = dept_env["org_a"]
    dept_a1 = dept_env["dept_a1"]
    emp_h = _headers(dept_env["emp_a"], org_a)
    admin_h = _headers(dept_env["admin"])

    for hdrs in (emp_h, admin_h):
        assert client.get("/api/departments", headers=hdrs).status_code == 403
        assert client.get(f"/api/departments/{dept_a1.id}", headers=hdrs).status_code == 403
        assert client.post("/api/departments", json={"name": "X"}, headers=hdrs).status_code == 403
        assert client.patch(f"/api/departments/{dept_a1.id}", json={"name": "X"}, headers=hdrs).status_code == 403
        assert client.patch(f"/api/departments/{dept_a1.id}/status", json={"is_active": False}, headers=hdrs).status_code == 403


def test_cross_company_department_access_returns_404(client, dept_env):
    org_a = dept_env["org_a"]
    dept_b1 = dept_env["dept_b1"]

    for hdrs in (
        _headers(dept_env["owner_a"], org_a),
        _headers(dept_env["hr_a"], org_a),
        _headers(dept_env["mgr_a"], org_a),
    ):
        assert client.get(f"/api/departments/{dept_b1.id}", headers=hdrs).status_code == 404

    for hdrs in (_headers(dept_env["owner_a"], org_a), _headers(dept_env["hr_a"], org_a)):
        assert client.patch(f"/api/departments/{dept_b1.id}", json={"name": "Hijack"}, headers=hdrs).status_code == 404
        assert client.patch(f"/api/departments/{dept_b1.id}/status", json={"is_active": False}, headers=hdrs).status_code == 404


def test_inactive_department_accepts_no_new_members(client, dept_env):
    db = dept_env["db"]
    org_a = dept_env["org_a"]
    dept_a1 = dept_env["dept_a1"]
    owner_h = _headers(dept_env["owner_a"], org_a)

    _, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email="new_joiner@a.com",
        full_name="New Joiner",
        role_id=RoleEnum.EMPLOYEE,
        organization_id=org_a.id,
        department_id=dept_a1.id,
        commit=True,
    )

    # Deactivate department
    assert client.patch(f"/api/departments/{dept_a1.id}/status", json={"is_active": False}, headers=owner_h).status_code == 200

    # Completing invite into inactive department fails (409) and rolls back user & token use
    fail_resp = client.post(
        "/api/activation/complete",
        json={"token": raw_token, "username": "newjoiner", "password": "JoinPassword1!"},
    )
    assert fail_resp.status_code == 409
    db.expire_all()
    assert db.scalar(select(User).where(User.email == "new_joiner@a.com")) is None

    # Reactivating department allows member completion
    assert client.patch(f"/api/departments/{dept_a1.id}/status", json={"is_active": True}, headers=owner_h).status_code == 200
    ok_resp = client.post(
        "/api/activation/complete",
        json={"token": raw_token, "username": "newjoiner", "password": "JoinPassword1!"},
    )
    assert ok_resp.status_code == 200
    db.expire_all()
    new_user = db.scalar(select(User).where(User.email == "new_joiner@a.com"))
    assert new_user is not None
    membership = db.scalar(select(Membership).where(Membership.user_id == new_user.id))
    assert membership is not None and membership.department_id == dept_a1.id
