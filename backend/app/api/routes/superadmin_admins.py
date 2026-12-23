from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.deps import require_platform_roles
from app.database.session import get_db
from app.models.action_token import ActionToken
from app.models.user import User
from app.schemas.user import (
    AdminInvitationItem,
    AdminInvitationListResponse,
    AdminInviteCreate,
    AdminListItem,
    AdminListResponse,
    AdminStatusUpdate,
)
from app.services.admin_service import (
    create_admin_invitation,
    get_admin,
    list_admin_invitations,
    list_admins,
    resend_admin_invitation,
    revoke_admin_invitation,
    set_admin_status,
    soft_delete_admin,
)

router = APIRouter(prefix="/api/superadmin/admins", tags=["SuperAdmin - Admin Management"])
superadmin_only = require_platform_roles("SuperAdmin")


def _admin_item(user: User) -> AdminListItem:
    return AdminListItem(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name if user.role else "Admin",
        is_active=user.is_active,
        deleted_at=user.deleted_at,
        created_at=user.created_at,
        updated_at=user.updated_at,
        last_login_at=user.last_login_at,
    )


def _invitation_status(token: ActionToken) -> str:
    if token.used_at is not None:
        return "used"
    if token.revoked_at is not None:
        return "revoked"
    expires_at = token.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= datetime.now(timezone.utc):
        return "expired"
    return "pending"


def _invitation_item(token: ActionToken) -> AdminInvitationItem:
    return AdminInvitationItem(
        id=token.id,
        email=token.email,
        purpose=token.purpose,
        status=_invitation_status(token),
        role_id=token.role_id,
        invited_by=token.invited_by,
        expires_at=token.expires_at,
        used_at=token.used_at,
        revoked_at=token.revoked_at,
        created_at=token.created_at,
    )


@router.post("/invitations", response_model=AdminInvitationItem, status_code=201)
def create_admin_invitation_endpoint(
    payload: AdminInviteCreate,
    background_tasks: BackgroundTasks,
    superadmin: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    token = create_admin_invitation(db, superadmin, str(payload.email), background_tasks)
    return _invitation_item(token)


@router.get("/invitations", response_model=AdminInvitationListResponse)
def list_admin_invitations_endpoint(
    status: Literal["pending", "used", "revoked", "expired"] | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    items, total = list_admin_invitations(db, status, page, page_size)
    return AdminInvitationListResponse(
        items=[_invitation_item(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("/invitations/{id}/resend", response_model=AdminInvitationItem)
def resend_admin_invitation_endpoint(
    id: UUID,
    background_tasks: BackgroundTasks,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    token = resend_admin_invitation(db, id, background_tasks)
    return _invitation_item(token)


@router.delete("/invitations/{id}", status_code=204)
def revoke_admin_invitation_endpoint(
    id: UUID,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    revoke_admin_invitation(db, id)
    return Response(status_code=204)


@router.get("/", response_model=AdminListResponse)
def list_admins_endpoint(
    search: str | None = None,
    is_active: bool | None = None,
    include_deleted: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    items, total = list_admins(db, search, is_active, include_deleted, page, page_size)
    return AdminListResponse(items=[_admin_item(item) for item in items], total=total, page=page, page_size=page_size)


@router.get("/{id}", response_model=AdminListItem)
def get_admin_endpoint(
    id: UUID,
    include_deleted: bool = False,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    return _admin_item(get_admin(db, id, include_deleted))


@router.patch("/{id}/status", response_model=AdminListItem)
def set_status_endpoint(
    id: UUID,
    payload: AdminStatusUpdate,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    return _admin_item(set_admin_status(db, id, payload.is_active))


@router.delete("/{id}", status_code=204)
def delete_admin_endpoint(
    id: UUID,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    soft_delete_admin(db, id)
    return Response(status_code=204)
