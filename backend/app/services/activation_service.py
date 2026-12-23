from __future__ import annotations

from datetime import datetime, timezone
from typing import Protocol

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import (
    COMPANY_ROLE_IDS,
    ROLE_NAMES,
    ActionTokenPurpose,
    RegistrationStatus,
    RoleEnum,
)
from app.core.security import (
    hash_password,
    validate_password,
    validate_username,
    verify_password,
)
from app.models.action_token import ActionToken
from app.models.company_registration_request import CompanyRegistrationRequest
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.role import Role
from app.models.user import User
from app.repositories.membership_repository import MembershipRepository
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.user_repository import UserRepository
from app.schemas.activation import (
    ActivationCompleteRequest,
    ActivationCompleteResponse,
    ActivationValidateResponse,
)
from app.services import token_service
from app.services.department_service import ensure_department_accepts_members

_user_repo = UserRepository()


class ActivationPurposeHandler(Protocol):
    """Protocol for purpose-specific activation completion handlers."""

    def handle(
        self,
        db: Session,
        token: ActionToken,
        payload: ActivationCompleteRequest,
        existing_user: User | None,
    ) -> User: ...


def _ensure_active_account(user: User) -> None:
    if not user.is_active or user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is inactive")


def _resolve_or_create_invite_user(
    db: Session,
    token: ActionToken,
    payload: ActivationCompleteRequest,
    existing_user: User | None,
    *,
    user_role_id: int | None,
) -> User:
    if existing_user is not None:
        _ensure_active_account(existing_user)
        if not verify_password(payload.password, existing_user.password_hash):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
        return existing_user

    raw_username = (payload.username or "").strip()
    if not raw_username:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Username is required")
    try:
        validate_username(raw_username)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    normalized_username = raw_username.lower()
    if _user_repo.get_by_username(db, normalized_username) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username already exists")

    try:
        validate_password(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    resolved_full_name = (payload.full_name or token.full_name or "").strip()
    if not resolved_full_name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Full name is required")

    return _user_repo.create(
        db,
        username=normalized_username,
        email=token.email.strip().lower(),
        full_name=resolved_full_name,
        password_hash=hash_password(payload.password),
        role_id=user_role_id,
        is_active=True,
        created_by=token.invited_by,
    )


def _create_membership_if_absent(db: Session, token: ActionToken, user: User, role_id: int) -> Membership:
    if token.organization_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=token_service.INVALID_TOKEN_MESSAGE)

    existing_membership = db.scalar(
        select(Membership).where(
            Membership.user_id == user.id,
            Membership.organization_id == token.organization_id,
        )
    )
    if existing_membership is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User is already a member of this organization",
        )

    if token.department_id is not None:
        ensure_department_accepts_members(db, token.organization_id, token.department_id)

    membership = Membership(
        user_id=user.id,
        organization_id=token.organization_id,
        role_id=role_id,
        department_id=token.department_id,
        is_active=True,
        created_by=token.invited_by,
    )
    db.add(membership)
    db.flush()
    return membership


class AdminInviteHandler:
    """Completes a platform Admin invitation."""

    def handle(
        self,
        db: Session,
        token: ActionToken,
        payload: ActivationCompleteRequest,
        existing_user: User | None,
    ) -> User:
        if existing_user is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email already belongs to an existing account",
            )

        return _resolve_or_create_invite_user(
            db,
            token,
            payload,
            None,
            user_role_id=RoleEnum.ADMIN.value,
        )


class OwnerActivationHandler:
    """Completes an approved CompanyOwner activation link."""

    def handle(
        self,
        db: Session,
        token: ActionToken,
        payload: ActivationCompleteRequest,
        existing_user: User | None,
    ) -> User:
        if existing_user is not None and existing_user.role_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Platform accounts cannot hold organization memberships",
            )

        reg_request: CompanyRegistrationRequest | None = None
        if token.registration_request_id is not None:
            reg_request = db.scalar(
                select(CompanyRegistrationRequest)
                .where(CompanyRegistrationRequest.id == token.registration_request_id)
                .with_for_update()
            )
            if reg_request is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=token_service.INVALID_TOKEN_MESSAGE,
                )
            if reg_request.status != RegistrationStatus.APPROVED.value:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Registration request is not in approved state",
                )

        user = _resolve_or_create_invite_user(db, token, payload, existing_user, user_role_id=None)

        target_org_id = token.organization_id
        if target_org_id is None and reg_request is not None:
            org_repo = OrganizationRepository()
            existing_org = db.scalar(
                select(Organization).where(
                    func.lower(Organization.name) == reg_request.company_name.lower()
                )
            )
            if existing_org is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A company with this name is already registered",
                )

            org = org_repo.create(
                db,
                name=reg_request.company_name,
                code=org_repo.generate_unique_code(db, reg_request.company_name),
                is_active=True,
                created_by=user.id,
            )
            target_org_id = org.id
        elif target_org_id is not None:
            existing_membership = db.scalar(
                select(Membership).where(
                    Membership.user_id == user.id,
                    Membership.organization_id == target_org_id,
                )
            )
            if existing_membership is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="User is already a member of this organization",
                )

        if target_org_id is not None:
            if token.department_id is not None:
                ensure_department_accepts_members(db, target_org_id, token.department_id)
            db.add(
                Membership(
                    user_id=user.id,
                    organization_id=target_org_id,
                    role_id=token.role_id or RoleEnum.COMPANY_OWNER.value,
                    department_id=token.department_id,
                    is_active=True,
                    created_by=token.invited_by or user.id,
                )
            )
            db.flush()

        if reg_request is not None:
            reg_request.status = RegistrationStatus.ACTIVATED.value
            if target_org_id is not None:
                reg_request.organization_id = target_org_id
            db.flush()

        return user


class MemberInviteHandler:
    """Completes an organization member invitation."""

    def handle(
        self,
        db: Session,
        token: ActionToken,
        payload: ActivationCompleteRequest,
        existing_user: User | None,
    ) -> User:
        if existing_user is not None and existing_user.role_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Platform accounts cannot hold organization memberships",
            )
        if token.organization_id is None or token.role_id not in (
            RoleEnum.MANAGER.value,
            RoleEnum.HR.value,
            RoleEnum.EMPLOYEE.value,
        ):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=token_service.INVALID_TOKEN_MESSAGE)

        org = db.get(Organization, token.organization_id)
        if org is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")
        if not org.is_active:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Organization is inactive")

        if token.role_id == RoleEnum.EMPLOYEE.value and token.department_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Department is required for Employee role",
            )
        if token.department_id is not None:
            ensure_department_accepts_members(db, token.organization_id, token.department_id)

        membership_repo = MembershipRepository()
        if existing_user is not None:
            existing_membership = membership_repo.get_by_user_and_org(
                db,
                existing_user.id,
                token.organization_id,
            )
            if existing_membership is not None and existing_membership.deleted_at is None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="User is already a member of this organization",
                )

        user = _resolve_or_create_invite_user(db, token, payload, existing_user, user_role_id=None)

        existing_membership = membership_repo.get_by_user_and_org(db, user.id, token.organization_id)
        if existing_membership is not None:
            if existing_membership.deleted_at is None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="User is already a member of this organization",
                )
            existing_membership.deleted_at = None
            existing_membership.is_active = True
            existing_membership.role_id = token.role_id
            existing_membership.department_id = token.department_id
            existing_membership.created_by = token.invited_by
            existing_membership.updated_at = datetime.now(timezone.utc)
            db.flush()
            return user

        db.add(
            Membership(
                user_id=user.id,
                organization_id=token.organization_id,
                role_id=token.role_id,
                department_id=token.department_id,
                is_active=True,
                created_by=token.invited_by,
            )
        )
        db.flush()
        return user


class PasswordResetHandler:
    """Completes a one-time password reset link."""

    def handle(
        self,
        db: Session,
        token: ActionToken,
        payload: ActivationCompleteRequest,
        existing_user: User | None,
    ) -> User:
        if existing_user is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=token_service.INVALID_TOKEN_MESSAGE)
        _ensure_active_account(existing_user)

        try:
            validate_password(payload.password)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

        return _user_repo.update(
            db,
            existing_user,
            password_hash=hash_password(payload.password),
            token_version=existing_user.token_version + 1,
        )


_PURPOSE_HANDLERS: dict[str, ActivationPurposeHandler] = {
    ActionTokenPurpose.ADMIN_INVITE.value: AdminInviteHandler(),
    ActionTokenPurpose.OWNER_ACTIVATION.value: OwnerActivationHandler(),
    ActionTokenPurpose.MEMBER_INVITE.value: MemberInviteHandler(),
    ActionTokenPurpose.PASSWORD_RESET.value: PasswordResetHandler(),
}


def register_purpose_handler(
    purpose: ActionTokenPurpose | str,
    handler: ActivationPurposeHandler,
) -> None:
    """Register or override the handler for a given action token purpose."""
    purpose_value = ActionTokenPurpose(purpose).value
    _PURPOSE_HANDLERS[purpose_value] = handler


def get_purpose_handler(purpose: ActionTokenPurpose | str) -> ActivationPurposeHandler:
    """Retrieve the registered handler for a given action token purpose."""
    handler = _PURPOSE_HANDLERS.get(str(purpose))
    if handler is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=token_service.INVALID_TOKEN_MESSAGE)
    return handler


def _resolve_company_name(db: Session, token: ActionToken) -> str | None:
    if token.organization_id is not None:
        org_name = db.scalar(select(Organization.name).where(Organization.id == token.organization_id))
        if org_name is not None:
            return org_name
    if token.registration_request_id is not None:
        return db.scalar(
            select(CompanyRegistrationRequest.company_name).where(
                CompanyRegistrationRequest.id == token.registration_request_id
            )
        )
    return None


def _resolve_role_name(db: Session, token: ActionToken) -> str | None:
    if token.role_id is None:
        return None
    role_name = db.scalar(select(Role.name).where(Role.id == token.role_id))
    if role_name is not None:
        return role_name
    try:
        return ROLE_NAMES.get(RoleEnum(token.role_id))
    except ValueError:
        return None


def validate_activation(db: Session, raw_token: str) -> ActivationValidateResponse:
    """Validate an activation token and return non-sensitive preview metadata."""
    token = token_service.validate_token(db, raw_token)
    existing_user = _user_repo.get_by_email(db, token.email)

    return ActivationValidateResponse(
        purpose=token.purpose,
        email=token.email,
        full_name=token.full_name,
        company=_resolve_company_name(db, token),
        role=_resolve_role_name(db, token),
        account_exists=existing_user is not None,
    )


def complete_activation(db: Session, payload: ActivationCompleteRequest) -> ActivationCompleteResponse:
    """Atomically consume a one-time token and execute its purpose handler in one transaction."""
    try:
        token = token_service.consume_token(db, payload.token)

        existing_user = (
            _user_repo.get_by_id(db, token.user_id)
            if token.user_id is not None
            else _user_repo.get_by_email(db, token.email)
        )
        if existing_user is not None and existing_user.email.lower() != token.email.lower():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=token_service.INVALID_TOKEN_MESSAGE)

        handler = get_purpose_handler(token.purpose)
        user = handler.handle(db, token, payload, existing_user)

        db.commit()
        db.refresh(user)
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Account or membership conflict while completing activation",
        )
    except Exception:
        db.rollback()
        raise

    return ActivationCompleteResponse(
        detail="Activation completed successfully",
        purpose=token.purpose,
        user_id=user.id,
        email=user.email,
        username=user.username,
    )
