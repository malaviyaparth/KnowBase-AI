from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from app.api.routes.auth import _user_shape
from app.api.routes.superadmin_admins import _admin_item
from app.core.deps import get_current_token_payload, get_current_user, require_platform_roles
from app.core.security import create_access_token, decode_access_token, hash_password
from app.main import application
from app.models.role import Role
from app.models.user import User
from app.services import admin_service, auth_service


def test_fastapi_app_routes_registered():
    openapi_paths = application.openapi()["paths"]
    paths = set(openapi_paths.keys())
    assert "/api/auth/login" in paths
    assert "/api/auth/select-company" in paths
    assert "/api/auth/me" in paths
    assert "/api/auth/change-password" in paths
    assert "/api/auth/forgot-password" in paths
    assert "/api/auth/reset-password" in paths
    assert "/api/superadmin/admins/" in paths
    assert "/api/superadmin/admins/invitations" in paths
    assert "/api/company-requests" in paths
    assert "/api/admin/company-requests" in paths
    assert "/api/admin/organizations" in paths
    assert "/api/admin/organizations/{id}/status" in paths
    assert "/api/departments" in paths
    assert "/api/departments/{id}" in paths
    assert "/api/departments/{id}/status" in paths
    assert "/api/members" in paths
    assert "/api/members/invitations" in paths
    assert "/api/members/{id}" in paths
    assert "/api/members/{id}/status" in paths
    assert "post" not in openapi_paths["/api/superadmin/admins/"]


def test_create_access_token_claims_sub_org_optional_ver_iat_exp():
    platform_user = User(
        id=uuid4(),
        username="superadmin",
        email="super@knowbase.ai",
        full_name="Super Admin",
        password_hash="hash",
        role_id=1,
        token_version=0,
    )
    token, expires_in = create_access_token(platform_user)
    payload = decode_access_token(token)
    assert expires_in > 0
    assert payload["sub"] == str(platform_user.id)
    assert payload["ver"] == 0
    assert "org" not in payload
    assert "iat" in payload and "exp" in payload

    org_id = uuid4()
    company_user = User(
        id=uuid4(),
        username="owner",
        email="owner@acme.com",
        full_name="Owner",
        password_hash="hash",
        role_id=None,
        token_version=3,
    )
    token2, _ = create_access_token(company_user, organization_id=org_id)
    payload2 = decode_access_token(token2)
    assert payload2["sub"] == str(company_user.id)
    assert payload2["org"] == str(org_id)
    assert payload2["ver"] == 3
    assert "iat" in payload2 and "exp" in payload2


def test_get_current_user_rejects_stale_token_version(monkeypatch):
    user_id = uuid4()
    user = User(
        id=user_id,
        username="admin1",
        email="admin1@knowbase.ai",
        full_name="Admin One",
        password_hash="hash",
        role_id=2,
        token_version=1,
        is_active=True,
    )
    user.role = Role(id=2, name="Admin")
    stale_token, _ = create_access_token(user)
    user.token_version = 2

    monkeypatch.setattr("app.core.deps.UserRepository.get_by_id", lambda self, db, uid: user)
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=stale_token)
    payload = get_current_token_payload(credentials=creds)
    with pytest.raises(HTTPException) as exc:
        get_current_user(payload=payload, db=MagicMock())
    assert exc.value.status_code == 401


def test_require_platform_roles_rejects_user_without_platform_role():
    company_user = User(
        id=uuid4(),
        username="member",
        email="member@acme.com",
        full_name="Member",
        password_hash="hash",
        role_id=None,
        token_version=0,
        is_active=True,
    )
    company_user.role = None
    dep = require_platform_roles("SuperAdmin")
    with pytest.raises(HTTPException) as exc:
        dep(current_user=company_user)
    assert exc.value.status_code == 403


def test_route_response_shapes_work_without_org_dept_columns():
    now = datetime.now(timezone.utc)
    user = User(
        id=uuid4(),
        username="admin1",
        email="admin1@knowbase.ai",
        full_name="Admin One",
        password_hash="hash",
        role_id=2,
        token_version=0,
        is_active=True,
        created_at=now,
        updated_at=now,
    )
    user.role = Role(id=2, name="Admin")

    user_resp = _user_shape(user)
    assert user_resp.role == "Admin"
    assert user_resp.organization_id is None
    assert user_resp.department_id is None

    admin_item = _admin_item(user)
    assert admin_item.role == "Admin"
    assert admin_item.organization_id is None

    user.role = None
    user.role_id = None
    assert _user_shape(user).role is None


def test_auth_login_rejects_company_user_with_no_memberships(monkeypatch):
    company_user = User(
        id=uuid4(),
        username="employee1",
        email="employee1@acme.com",
        full_name="Employee One",
        password_hash=hash_password("StrongPass1!"),
        role_id=None,
        token_version=0,
        is_active=True,
    )
    company_user.role = None

    monkeypatch.setattr(auth_service, "_redis_client", lambda: None)
    monkeypatch.setattr("app.services.auth_service.UserRepository.get_by_identifier", lambda self, db, ident: company_user)
    monkeypatch.setattr("app.services.auth_service.MembershipRepository.list_active_for_user", lambda self, db, uid: [])

    fake_request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))
    with pytest.raises(HTTPException) as exc:
        auth_service.login(MagicMock(), "employee1", "StrongPass1!", fake_request)
    assert exc.value.status_code == 401


def test_admin_invitation_does_not_create_user_until_activated(monkeypatch):
    superadmin = User(id=uuid4(), username="sa", email="sa@knowbase.ai", full_name="SA", password_hash="h", role_id=1)
    created_users = []

    monkeypatch.setattr(admin_service.repo, "get_by_email", lambda db, e: None)
    monkeypatch.setattr(admin_service.repo, "create", lambda db, **v: created_users.append(v))
    monkeypatch.setattr(
        "app.services.admin_service.token_service.create_token",
        lambda db, **kw: (
            SimpleNamespace(
                id=uuid4(),
                email=kw["email"],
                purpose=kw["purpose"].value,
                role_id=kw["role_id"],
                invited_by=kw["invited_by"],
                expires_at=datetime.now(timezone.utc),
                used_at=None,
                revoked_at=None,
                created_at=datetime.now(timezone.utc),
            ),
            "raw-tok",
        ),
    )
    monkeypatch.setattr("app.services.admin_service.enqueue_activation_email", lambda *a, **kw: None)

    bg = MagicMock()
    token = admin_service.create_admin_invitation(MagicMock(), superadmin, "Admin@KnowBase.ai", bg)
    assert token.email == "admin@knowbase.ai"
    assert token.role_id == 2
    assert created_users == []
