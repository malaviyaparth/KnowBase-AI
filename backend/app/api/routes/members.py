from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.constants import ROLE_NAMES, RoleEnum
from app.core.deps import require_company_roles
from app.database.session import get_db
from app.models.action_token import ActionToken
from app.models.membership import Membership
from app.schemas.member import (
    MemberInvitationItem,
    MemberInvitationListResponse,
    MemberInviteCreate,
    MemberItem,
    MemberListResponse,
    MemberStatusUpdate,
)
from app.services.member_service import (
    get_member,
    invite_member,
    list_member_invitations,
    list_members,
    resend_member_invitation,
    revoke_member_invitation,
    set_member_status,
    soft_delete_member,
)

router = APIRouter(prefix="/api/members", tags=["Members"])
member_managers = require_company_roles("CompanyOwner", "HR", "Manager")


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


def _invitation_item(token: ActionToken) -> MemberInvitationItem:
    role_name = ROLE_NAMES.get(RoleEnum(token.role_id)) if token.role_id else None
    return MemberInvitationItem(
        id=token.id,
        email=token.email,
        full_name=token.full_name,
        purpose=token.purpose,
        status=_invitation_status(token),
        role=role_name,
        organization_id=token.organization_id,
        department_id=token.department_id,
        invited_by=token.invited_by,
        expires_at=token.expires_at,
        used_at=token.used_at,
        revoked_at=token.revoked_at,
        created_at=token.created_at,
    )


def _member_item(membership: Membership) -> MemberItem:
    return MemberItem(
        id=membership.id,
        user_id=membership.user_id,
        organization_id=membership.organization_id,
        username=membership.user.username,
        email=membership.user.email,
        full_name=membership.user.full_name,
        role=membership.role.name,
        department_id=membership.department_id,
        department_name=membership.department.name if membership.department else None,
        is_active=membership.is_active,
        created_at=membership.created_at,
        updated_at=membership.updated_at,
    )


@router.post("/invitations", response_model=MemberInvitationItem, status_code=201)
def invite_member_endpoint(
    payload: MemberInviteCreate,
    background_tasks: BackgroundTasks,
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    token = invite_member(
        db,
        actor,
        email=str(payload.email),
        full_name=payload.full_name,
        role=payload.role,
        department_id=payload.department_id,
        background_tasks=background_tasks,
    )
    return _invitation_item(token)


@router.get("/invitations", response_model=MemberInvitationListResponse)
def list_member_invitations_endpoint(
    status: Literal["pending", "used", "revoked", "expired"] | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    items, total = list_member_invitations(
        db,
        actor,
        status_filter=status,
        page=page,
        page_size=page_size,
    )
    return MemberInvitationListResponse(
        items=[_invitation_item(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("/invitations/{id}/resend", response_model=MemberInvitationItem)
def resend_member_invitation_endpoint(
    id: UUID,
    background_tasks: BackgroundTasks,
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    token = resend_member_invitation(db, actor, id, background_tasks)
    return _invitation_item(token)


@router.delete("/invitations/{id}", status_code=204)
def revoke_member_invitation_endpoint(
    id: UUID,
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    revoke_member_invitation(db, actor, id)
    return Response(status_code=204)


@router.get("", response_model=MemberListResponse)
def list_members_endpoint(
    search: str | None = None,
    role: Literal["CompanyOwner", "Manager", "HR", "Employee"] | None = None,
    department_id: UUID | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    items, total = list_members(
        db,
        actor,
        search=search,
        role=role,
        department_id=department_id,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )
    return MemberListResponse(
        items=[_member_item(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{id}", response_model=MemberItem)
def get_member_endpoint(
    id: UUID,
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    return _member_item(get_member(db, actor, id))


@router.patch("/{id}/status", response_model=MemberItem)
def set_member_status_endpoint(
    id: UUID,
    payload: MemberStatusUpdate,
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    return _member_item(set_member_status(db, actor, id, payload.is_active))


@router.delete("/{id}", status_code=204)
def soft_delete_member_endpoint(
    id: UUID,
    actor: Membership = Depends(member_managers),
    db: Session = Depends(get_db),
):
    soft_delete_member(db, actor, id)
    return Response(status_code=204)
