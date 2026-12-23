from datetime import datetime, timezone
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.orm import Session

from app.core.constants import ROLE_NAMES, ActionTokenPurpose, RoleEnum
from app.models.action_token import ActionToken
from app.models.membership import Membership
from app.repositories.action_token_repository import ActionTokenRepository
from app.repositories.membership_repository import MembershipRepository
from app.repositories.user_repository import UserRepository
from app.services import token_service
from app.services.department_service import ensure_department_accepts_members
from app.services.email_service import enqueue_activation_email

membership_repo = MembershipRepository()
token_repo = ActionTokenRepository()
user_repo = UserRepository()

_NAME_TO_ROLE: dict[str, RoleEnum] = {name: role for role, name in ROLE_NAMES.items()}
_INVITABLE_COMPANY_ROLES = {
    RoleEnum.MANAGER.value,
    RoleEnum.HR.value,
    RoleEnum.EMPLOYEE.value,
}


def _parse_invite_role(role_name: str) -> RoleEnum:
    role_enum = _NAME_TO_ROLE.get(role_name.strip())
    if role_enum is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid role name",
        )
    if role_enum.value not in _INVITABLE_COMPANY_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden",
        )
    return role_enum


def _assert_can_manage_target(
    actor: Membership,
    *,
    target_role_id: int,
    target_department_id: UUID | None,
) -> None:
    if actor.role_id == RoleEnum.COMPANY_OWNER.value:
        if target_role_id not in _INVITABLE_COMPANY_ROLES:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        return

    if actor.role_id == RoleEnum.HR.value:
        if target_role_id != RoleEnum.EMPLOYEE.value:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        return

    if actor.role_id == RoleEnum.MANAGER.value:
        if (
            actor.department_id is None
            or target_role_id != RoleEnum.EMPLOYEE.value
            or target_department_id != actor.department_id
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        return

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")


def _assert_can_read_target(
    actor: Membership,
    *,
    target_role_id: int,
    target_department_id: UUID | None,
) -> None:
    if actor.role_id == RoleEnum.COMPANY_OWNER.value:
        return
    _assert_can_manage_target(
        actor,
        target_role_id=target_role_id,
        target_department_id=target_department_id,
    )


def _assert_not_owner_or_self(actor: Membership, target: Membership) -> None:
    if target.role_id == RoleEnum.COMPANY_OWNER.value or target.user_id == actor.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot modify the organization owner or your own membership",
        )


def _assert_not_existing_member(db: Session, email: str, organization_id: UUID) -> None:
    existing_user = user_repo.get_by_email(db, email)
    if existing_user is None:
        return
    if existing_user.role_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Platform accounts cannot hold organization memberships",
        )
    existing_membership = membership_repo.get_by_user_and_org(db, existing_user.id, organization_id)
    if existing_membership is not None and existing_membership.deleted_at is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already a member of this organization",
        )


def invite_member(
    db: Session,
    actor: Membership,
    *,
    email: str,
    full_name: str,
    role: str,
    department_id: UUID | None,
    background_tasks: BackgroundTasks,
) -> ActionToken:
    clean_full_name = full_name.strip()
    if not clean_full_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Full name is required",
        )

    target_role = _parse_invite_role(role)
    _assert_can_manage_target(
        actor,
        target_role_id=target_role.value,
        target_department_id=department_id,
    )

    if target_role == RoleEnum.EMPLOYEE and department_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Department is required for Employee role",
        )

    if department_id is not None:
        ensure_department_accepts_members(db, actor.organization_id, department_id)

    clean_email = email.strip().lower()
    _assert_not_existing_member(db, clean_email, actor.organization_id)

    token, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        email=clean_email,
        full_name=clean_full_name,
        role_id=target_role.value,
        organization_id=actor.organization_id,
        department_id=department_id,
        invited_by=actor.user_id,
        commit=True,
    )
    enqueue_activation_email(
        background_tasks,
        to_email=token.email,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        raw_token=raw_token,
        full_name=clean_full_name,
        company_name=actor.organization.name,
        role_name=ROLE_NAMES[target_role],
    )
    return token


def list_member_invitations(
    db: Session,
    actor: Membership,
    *,
    status_filter: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[ActionToken], int]:
    if actor.role_id == RoleEnum.COMPANY_OWNER.value:
        role_id = None
        department_id = None
        empty = False
    elif actor.role_id == RoleEnum.HR.value:
        role_id = RoleEnum.EMPLOYEE.value
        department_id = None
        empty = False
    else:
        role_id = RoleEnum.EMPLOYEE.value
        department_id = actor.department_id
        empty = actor.department_id is None

    return token_repo.list_by_purpose(
        db,
        purpose=ActionTokenPurpose.MEMBER_INVITE.value,
        organization_id=actor.organization_id,
        role_id=role_id,
        department_id=department_id,
        empty=empty,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


def _get_org_member_invitation(db: Session, actor: Membership, invitation_id: UUID) -> ActionToken:
    existing = token_repo.get_by_id(db, invitation_id)
    if (
        existing is None
        or existing.purpose != ActionTokenPurpose.MEMBER_INVITE.value
        or existing.organization_id != actor.organization_id
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member invitation not found")

    _assert_can_manage_target(
        actor,
        target_role_id=existing.role_id or 0,
        target_department_id=existing.department_id,
    )
    return existing


def resend_member_invitation(
    db: Session,
    actor: Membership,
    invitation_id: UUID,
    background_tasks: BackgroundTasks,
) -> ActionToken:
    existing = _get_org_member_invitation(db, actor, invitation_id)
    if existing.used_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Invitation has already been used")

    if existing.department_id is not None:
        ensure_department_accepts_members(db, actor.organization_id, existing.department_id)
    _assert_not_existing_member(db, existing.email, actor.organization_id)

    new_token, raw_token = token_service.resend_token(db, token_id=invitation_id, commit=True)
    role_name = ROLE_NAMES.get(RoleEnum(new_token.role_id)) if new_token.role_id else None
    enqueue_activation_email(
        background_tasks,
        to_email=new_token.email,
        purpose=ActionTokenPurpose.MEMBER_INVITE,
        raw_token=raw_token,
        full_name=new_token.full_name,
        company_name=actor.organization.name,
        role_name=role_name,
    )
    return new_token


def revoke_member_invitation(db: Session, actor: Membership, invitation_id: UUID) -> None:
    _get_org_member_invitation(db, actor, invitation_id)
    token_service.revoke_token(db, invitation_id, commit=True)


def list_members(
    db: Session,
    actor: Membership,
    *,
    search: str | None = None,
    role: str | None = None,
    department_id: UUID | None = None,
    is_active: bool | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Membership], int]:
    role_id: int | None = None
    if role is not None:
        role_enum = _NAME_TO_ROLE.get(role)
        role_id = role_enum.value if role_enum else None

    if actor.role_id == RoleEnum.COMPANY_OWNER.value:
        allowed_role_ids = None
        only_department_id = None
        empty = False
    elif actor.role_id == RoleEnum.HR.value:
        allowed_role_ids = (RoleEnum.EMPLOYEE.value,)
        only_department_id = None
        empty = False
    else:
        allowed_role_ids = (RoleEnum.EMPLOYEE.value,)
        only_department_id = actor.department_id
        empty = actor.department_id is None

    return membership_repo.list_for_org(
        db,
        actor.organization_id,
        allowed_role_ids=allowed_role_ids,
        only_department_id=only_department_id,
        empty=empty,
        search=search,
        role_id=role_id,
        department_id=department_id,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )


def get_member(db: Session, actor: Membership, membership_id: UUID) -> Membership:
    target = membership_repo.get_by_id_for_org(db, actor.organization_id, membership_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    _assert_can_read_target(
        actor,
        target_role_id=target.role_id,
        target_department_id=target.department_id,
    )
    return target


def set_member_status(
    db: Session,
    actor: Membership,
    membership_id: UUID,
    is_active: bool,
) -> Membership:
    target = membership_repo.get_by_id_for_org(db, actor.organization_id, membership_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    _assert_not_owner_or_self(actor, target)
    _assert_can_manage_target(
        actor,
        target_role_id=target.role_id,
        target_department_id=target.department_id,
    )
    membership_repo.update(db, target, is_active=is_active)
    db.commit()
    db.refresh(target)
    return target


def soft_delete_member(db: Session, actor: Membership, membership_id: UUID) -> None:
    target = membership_repo.get_by_id_for_org(db, actor.organization_id, membership_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    _assert_not_owner_or_self(actor, target)
    _assert_can_manage_target(
        actor,
        target_role_id=target.role_id,
        target_department_id=target.department_id,
    )
    membership_repo.update(
        db,
        target,
        is_active=False,
        deleted_at=datetime.now(timezone.utc),
    )
    db.commit()
