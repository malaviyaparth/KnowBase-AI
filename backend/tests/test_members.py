from urllib.parse import urlparse
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.constants import ActionTokenPurpose, RoleEnum
from app.core.security import create_access_token, hash_password
from app.database.session import get_db
from app.main import application
from app.models.department import Department
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.user import User
from app.services import auth_service, email_service
from tests.sqlite_db import create_sqlite_session_factory


def _extract_token(payload: email_service.EmailPayload) -> str:
    for line in payload.text_body.splitlines():
        if "#token=" in line:
            return urlparse(line.strip()).fragment.split("token=", 1)[1]
    raise AssertionError("Activation token not found in email")


@pytest.fixture()
def members_env(monkeypatch):
    console = email_service.ConsoleEmailBackend()
    monkeypatch.setattr(email_service, "get_email_backend", lambda: console)
    monkeypatch.setattr(auth_service, "_redis_client", lambda: None)

    engine, SessionFactory = create_sqlite_session_factory()
    db = SessionFactory()
    try:
        org_a = Organization(name="Org Alpha", code="org-alpha", is_active=True)
        org_b = Organization(name="Org Beta", code="org-beta", is_active=True)
        db.add_all([org_a, org_b])
        db.flush()

        dept_a1 = Department(organization_id=org_a.id, name="Engineering", is_active=True)
        dept_a2 = Department(organization_id=org_a.id, name="Sales", is_active=True)
        dept_b1 = Department(organization_id=org_b.id, name="Operations", is_active=True)
        db.add_all([dept_a1, dept_a2, dept_b1])
        db.flush()

        owner_a = User(username="owner_a", email="ownera@a.com", full_name="Owner A", password_hash=hash_password("Pass123!"), role_id=None)
        hr_a = User(username="hr_a", email="hra@a.com", full_name="HR A", password_hash=hash_password("Pass123!"), role_id=None)
        mgr_a1 = User(username="mgr_a1", email="mgra1@a.com", full_name="Mgr A1", password_hash=hash_password("Pass123!"), role_id=None)
        mgr_no_dept = User(username="mgr_nodept", email="mgrnd@a.com", full_name="Mgr NoDept", password_hash=hash_password("Pass123!"), role_id=None)
        emp_a1 = User(username="emp_a1", email="empa1@a.com", full_name="Emp A1", password_hash=hash_password("Pass123!"), role_id=None)
        emp_a2 = User(username="emp_a2", email="empa2@a.com", full_name="Emp A2", password_hash=hash_password("Pass123!"), role_id=None)
        owner_b = User(username="owner_b", email="ownerb@b.com", full_name="Owner B", password_hash=hash_password("Pass123!"), role_id=None)
        emp_b1 = User(username="emp_b1", email="empb1@b.com", full_name="Emp B1", password_hash=hash_password("Pass123!"), role_id=None)
        admin = User(username="admin_p", email="admin@p.com", full_name="Admin P", password_hash=hash_password("Pass123!"), role_id=RoleEnum.ADMIN)
        db.add_all([owner_a, hr_a, mgr_a1, mgr_no_dept, emp_a1, emp_a2, owner_b, emp_b1, admin])
        db.flush()

        m_owner_a = Membership(user_id=owner_a.id, organization_id=org_a.id, role_id=RoleEnum.COMPANY_OWNER)
        m_hr_a = Membership(user_id=hr_a.id, organization_id=org_a.id, role_id=RoleEnum.HR)
        m_mgr_a1 = Membership(user_id=mgr_a1.id, organization_id=org_a.id, role_id=RoleEnum.MANAGER, department_id=dept_a1.id)
        m_mgr_nd = Membership(user_id=mgr_no_dept.id, organization_id=org_a.id, role_id=RoleEnum.MANAGER, department_id=None)
        m_emp_a1 = Membership(user_id=emp_a1.id, organization_id=org_a.id, role_id=RoleEnum.EMPLOYEE, department_id=dept_a1.id)
        m_emp_a2 = Membership(user_id=emp_a2.id, organization_id=org_a.id, role_id=RoleEnum.EMPLOYEE, department_id=dept_a2.id)
        m_owner_b = Membership(user_id=owner_b.id, organization_id=org_b.id, role_id=RoleEnum.COMPANY_OWNER)
        m_emp_b1 = Membership(user_id=emp_b1.id, organization_id=org_b.id, role_id=RoleEnum.EMPLOYEE, department_id=dept_b1.id)
        db.add_all([m_owner_a, m_hr_a, m_mgr_a1, m_mgr_nd, m_emp_a1, m_emp_a2, m_owner_b, m_emp_b1])
        db.commit()

        yield {
            "db": db,
            "SessionFactory": SessionFactory,
            "console": console,
            "org_a": org_a,
            "org_b": org_b,
            "dept_a1": dept_a1,
            "dept_a2": dept_a2,
            "dept_b1": dept_b1,
            "owner_a": owner_a,
            "hr_a": hr_a,
            "mgr_a1": mgr_a1,
            "mgr_no_dept": mgr_no_dept,
            "emp_a1": emp_a1,
            "emp_a2": emp_a2,
            "owner_b": owner_b,
            "emp_b1": emp_b1,
            "admin": admin,
            "m_owner_a": m_owner_a,
            "m_hr_a": m_hr_a,
            "m_mgr_a1": m_mgr_a1,
            "m_mgr_nd": m_mgr_nd,
            "m_emp_a1": m_emp_a1,
            "m_emp_a2": m_emp_a2,
            "m_owner_b": m_owner_b,
            "m_emp_b1": m_emp_b1,
        }
    finally:
        db.close()
        engine.dispose()


@pytest.fixture()
def client(members_env):
    SessionFactory = members_env["SessionFactory"]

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


def test_full_permission_matrix_for_invitations_and_members(client, members_env):
    org_a = members_env["org_a"]
    dept_a1 = members_env["dept_a1"]
    dept_a2 = members_env["dept_a2"]

    owner_h = _headers(members_env["owner_a"], org_a)
    hr_h = _headers(members_env["hr_a"], org_a)
    mgr_h = _headers(members_env["mgr_a1"], org_a)
    mgr_nd_h = _headers(members_env["mgr_no_dept"], org_a)
    emp_h = _headers(members_env["emp_a1"], org_a)
    admin_h = _headers(members_env["admin"])

    # Employee and Platform Admin have no access
    for hdrs in (emp_h, admin_h):
        assert client.get("/api/members", headers=hdrs).status_code == 403
        assert client.get("/api/members/invitations", headers=hdrs).status_code == 403
        assert (
            client.post(
                "/api/members/invitations",
                json={"email": "x@a.com", "full_name": "X", "role": "Employee", "department_id": str(dept_a1.id)},
                headers=hdrs,
            ).status_code
            == 403
        )

    # Employee requires department_id
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "needdept@a.com", "full_name": "Need Dept", "role": "Employee"},
            headers=owner_h,
        ).status_code
        == 422
    )

    # CompanyOwner can invite Manager, HR, Employee; cannot invite CompanyOwner
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "owner2@a.com", "full_name": "O2", "role": "CompanyOwner"},
            headers=owner_h,
        ).status_code
        == 403
    )
    inv_mgr = client.post(
        "/api/members/invitations",
        json={"email": "newmgr@a.com", "full_name": "New Mgr", "role": "Manager", "department_id": str(dept_a2.id)},
        headers=owner_h,
    )
    inv_hr = client.post(
        "/api/members/invitations",
        json={"email": "newhr@a.com", "full_name": "New HR", "role": "HR"},
        headers=owner_h,
    )
    assert inv_mgr.status_code == 201
    assert inv_hr.status_code == 201

    # HR can invite Employee only (403 for Manager/HR/CompanyOwner)
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "m2@a.com", "full_name": "M2", "role": "Manager"},
            headers=hr_h,
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "h2@a.com", "full_name": "H2", "role": "HR"},
            headers=hr_h,
        ).status_code
        == 403
    )
    inv_emp_a2 = client.post(
        "/api/members/invitations",
        json={"email": "newemp2@a.com", "full_name": "New Emp 2", "role": "Employee", "department_id": str(dept_a2.id)},
        headers=hr_h,
    )
    assert inv_emp_a2.status_code == 201

    # Manager (dept_a1) can invite Employee in dept_a1 only (403 for dept_a2 or Manager/HR)
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "wrongdept@a.com", "full_name": "Wrong", "role": "Employee", "department_id": str(dept_a2.id)},
            headers=mgr_h,
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "mgr_try@a.com", "full_name": "M", "role": "Manager", "department_id": str(dept_a1.id)},
            headers=mgr_h,
        ).status_code
        == 403
    )
    inv_emp_a1 = client.post(
        "/api/members/invitations",
        json={"email": "newemp1@a.com", "full_name": "New Emp 1", "role": "Employee", "department_id": str(dept_a1.id)},
        headers=mgr_h,
    )
    assert inv_emp_a1.status_code == 201

    # Manager with no department cannot invite or see any invitations/members
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "nd@a.com", "full_name": "ND", "role": "Employee", "department_id": str(dept_a1.id)},
            headers=mgr_nd_h,
        ).status_code
        == 403
    )
    assert client.get("/api/members/invitations", headers=mgr_nd_h).json()["total"] == 0
    assert client.get("/api/members", headers=mgr_nd_h).json()["total"] == 0

    # Invitation listing, resend, and revoke follow same permissions
    assert client.get("/api/members/invitations", headers=owner_h).json()["total"] == 4
    assert client.get("/api/members/invitations", headers=hr_h).json()["total"] == 2  # only Employee invites
    assert client.get("/api/members/invitations", headers=mgr_h).json()["total"] == 1  # only dept_a1 Employee invite

    assert client.post(f"/api/members/invitations/{inv_mgr.json()['id']}/resend", headers=hr_h).status_code == 403
    assert client.delete(f"/api/members/invitations/{inv_emp_a2.json()['id']}", headers=mgr_h).status_code == 403
    assert client.post(f"/api/members/invitations/{inv_emp_a1.json()['id']}/resend", headers=mgr_h).status_code == 200
    assert client.delete(f"/api/members/invitations/{inv_emp_a1.json()['id']}", headers=mgr_h).status_code == 204

    # Member list scoping + search + role + department filters
    all_owner = client.get("/api/members", headers=owner_h).json()
    assert all_owner["total"] == 6
    assert client.get("/api/members?search=emp_a1", headers=owner_h).json()["total"] == 1
    assert client.get("/api/members?role=Manager", headers=owner_h).json()["total"] == 2
    assert client.get(f"/api/members?department_id={dept_a2.id}", headers=owner_h).json()["total"] == 1

    assert client.get("/api/members", headers=hr_h).json()["total"] == 2  # only emp_a1 & emp_a2
    assert client.get("/api/members", headers=mgr_h).json()["total"] == 1  # only emp_a1 in dept_a1

    # Member get & mutations permission boundaries
    m_owner_id = members_env["m_owner_a"].id
    m_hr_id = members_env["m_hr_a"].id
    m_mgr_id = members_env["m_mgr_a1"].id
    m_emp_a1_id = members_env["m_emp_a1"].id
    m_emp_a2_id = members_env["m_emp_a2"].id

    # Nobody can modify owner or themselves
    assert client.patch(f"/api/members/{m_owner_id}/status", json={"is_active": False}, headers=owner_h).status_code == 403
    assert client.delete(f"/api/members/{m_owner_id}", headers=owner_h).status_code == 403
    assert client.patch(f"/api/members/{m_hr_id}/status", json={"is_active": False}, headers=hr_h).status_code == 403
    assert client.delete(f"/api/members/{m_mgr_id}", headers=mgr_h).status_code == 403

    # HR cannot view or modify Manager/HR; can modify Employee
    assert client.get(f"/api/members/{m_mgr_id}", headers=hr_h).status_code == 403
    assert client.patch(f"/api/members/{m_mgr_id}/status", json={"is_active": False}, headers=hr_h).status_code == 403
    assert client.patch(f"/api/members/{m_emp_a2_id}/status", json={"is_active": False}, headers=hr_h).status_code == 200

    # Manager cannot view or modify emp_a2 (other dept); can modify emp_a1 (own dept)
    assert client.get(f"/api/members/{m_emp_a2_id}", headers=mgr_h).status_code == 403
    assert client.patch(f"/api/members/{m_emp_a2_id}/status", json={"is_active": False}, headers=mgr_h).status_code == 403
    assert client.patch(f"/api/members/{m_emp_a1_id}/status", json={"is_active": False}, headers=mgr_h).status_code == 200


def test_cross_company_isolation_and_only_this_company_affected(client, members_env):
    db = members_env["db"]
    org_a = members_env["org_a"]
    dept_b1 = members_env["dept_b1"]
    owner_a_h = _headers(members_env["owner_a"], org_a)
    m_emp_b1_id = members_env["m_emp_b1"].id

    # Cross-company member access returns 404
    assert client.get(f"/api/members/{m_emp_b1_id}", headers=owner_a_h).status_code == 404
    assert client.patch(f"/api/members/{m_emp_b1_id}/status", json={"is_active": False}, headers=owner_a_h).status_code == 404
    assert client.delete(f"/api/members/{m_emp_b1_id}", headers=owner_a_h).status_code == 404

    # Inviting with another company's department returns 404
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "cross@a.com", "full_name": "Cross", "role": "Employee", "department_id": str(dept_b1.id)},
            headers=owner_a_h,
        ).status_code
        == 404
    )

    # Cross-company invitation resend/revoke returns 404
    owner_b_h = _headers(members_env["owner_b"], members_env["org_b"])
    inv_b = client.post(
        "/api/members/invitations",
        json={"email": "bperson@b.com", "full_name": "B Person", "role": "Employee", "department_id": str(dept_b1.id)},
        headers=owner_b_h,
    )
    assert inv_b.status_code == 201
    inv_b_id = inv_b.json()["id"]
    assert client.post(f"/api/members/invitations/{inv_b_id}/resend", headers=owner_a_h).status_code == 404
    assert client.delete(f"/api/members/invitations/{inv_b_id}", headers=owner_a_h).status_code == 404


def test_user_joins_two_companies_and_deactivating_in_one_leaves_other_intact(client, members_env):
    db = members_env["db"]
    console = members_env["console"]
    org_a = members_env["org_a"]
    org_b = members_env["org_b"]
    dept_a1 = members_env["dept_a1"]
    dept_b1 = members_env["dept_b1"]
    owner_a_h = _headers(members_env["owner_a"], org_a)
    owner_b_h = _headers(members_env["owner_b"], org_b)

    # 1. Invite new user to Org A as Manager
    r1 = client.post(
        "/api/members/invitations",
        json={"email": "dual@person.com", "full_name": "Dual Person", "role": "Manager", "department_id": str(dept_a1.id)},
        headers=owner_a_h,
    )
    assert r1.status_code == 201
    tok1 = _extract_token(console.sent_messages[0])
    c1 = client.post(
        "/api/activation/complete",
        json={"token": tok1, "username": "dualperson", "password": "DualPassword1!"},
    )
    assert c1.status_code == 200
    dual_user_id = UUID(c1.json()["user_id"])

    # 2. Invite SAME email to Org B as Employee
    r2 = client.post(
        "/api/members/invitations",
        json={"email": "dual@person.com", "full_name": "Dual Person", "role": "Employee", "department_id": str(dept_b1.id)},
        headers=owner_b_h,
    )
    assert r2.status_code == 201
    tok2 = _extract_token(console.sent_messages[1])
    c2 = client.post(
        "/api/activation/complete",
        json={"token": tok2, "password": "DualPassword1!"},
    )
    assert c2.status_code == 200
    assert UUID(c2.json()["user_id"]) == dual_user_id
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(User).where(User.email == "dual@person.com")) == 1

    # 3. 409 if already active or inactive member in Org A
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "dual@person.com", "full_name": "Dual", "role": "HR"},
            headers=owner_a_h,
        ).status_code
        == 409
    )

    m_a = db.scalar(select(Membership).where(Membership.user_id == dual_user_id, Membership.organization_id == org_a.id))
    m_b = db.scalar(select(Membership).where(Membership.user_id == dual_user_id, Membership.organization_id == org_b.id))
    assert m_a is not None and m_b is not None

    # Deactivate in Org A -> Org B stays active, and inviting again to Org A still returns 409
    assert client.patch(f"/api/members/{m_a.id}/status", json={"is_active": False}, headers=owner_a_h).status_code == 200
    assert (
        client.post(
            "/api/members/invitations",
            json={"email": "dual@person.com", "full_name": "Dual", "role": "HR"},
            headers=owner_a_h,
        ).status_code
        == 409
    )

    # Dual user can still login and access Org B, while Org A is excluded
    login_resp = client.post("/api/auth/login", json={"identifier": "dualperson", "password": "DualPassword1!"})
    assert login_resp.status_code == 200
    assert len(login_resp.json()["memberships"]) == 1
    assert login_resp.json()["memberships"][0]["organization_id"] == str(org_b.id)

    # Soft-delete in Org A -> can be re-invited and revived in Org A!
    assert client.delete(f"/api/members/{m_a.id}", headers=owner_a_h).status_code == 204
    r3 = client.post(
        "/api/members/invitations",
        json={"email": "dual@person.com", "full_name": "Dual Person", "role": "HR"},
        headers=owner_a_h,
    )
    assert r3.status_code == 201
    tok3 = _extract_token(console.sent_messages[2])
    c3 = client.post(
        "/api/activation/complete",
        json={"token": tok3, "password": "DualPassword1!"},
    )
    assert c3.status_code == 200

    db.expire_all()
    revived = db.get(Membership, m_a.id)
    assert revived is not None
    assert revived.deleted_at is None
    assert revived.is_active is True
    assert revived.role_id == RoleEnum.HR.value
    assert revived.department_id is None


def test_member_invite_handler_rechecks_active_company_and_department(client, members_env):
    db = members_env["db"]
    console = members_env["console"]
    org_a = members_env["org_a"]
    dept_a1 = members_env["dept_a1"]
    owner_a_h = _headers(members_env["owner_a"], org_a)

    inv = client.post(
        "/api/members/invitations",
        json={"email": "late@a.com", "full_name": "Late User", "role": "Employee", "department_id": str(dept_a1.id)},
        headers=owner_a_h,
    )
    assert inv.status_code == 201
    raw_tok = _extract_token(console.sent_messages[0])

    # Deactivate company after invite sent -> completion fails (409) and rolls back token
    org_a.is_active = False
    db.commit()
    assert (
        client.post(
            "/api/activation/complete",
            json={"token": raw_tok, "username": "lateuser", "password": "LatePassword1!"},
        ).status_code
        == 409
    )

    # Reactivate company, deactivate department -> completion fails (409)
    org_a.is_active = True
    dept_a1.is_active = False
    db.commit()
    assert (
        client.post(
            "/api/activation/complete",
            json={"token": raw_tok, "username": "lateuser", "password": "LatePassword1!"},
        ).status_code
        == 409
    )
