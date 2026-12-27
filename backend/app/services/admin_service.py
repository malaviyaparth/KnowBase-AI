from datetime import datetime, timezone
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.orm import Session

from app.core.constants import ActionTokenPurpose, RoleEnum
from app.models.action_token import ActionToken
from app.models.user import User
from app.repositories.action_token_repository import ActionTokenRepository
from app.repositories.user_repository import UserRepository
from app.services import token_service
from app.services.email_service import EmailDeliveryError, enqueue_activation_email

repo = UserRepository()
token_repo = ActionTokenRepository()


def _send_admin_invite_and_commit(
    db: Session,
    background_tasks: BackgroundTasks,
    token: ActionToken,
    raw_token: str,
) -> ActionToken:
    """Deliver the admin invite immediately and roll back the token if delivery fails."""
    try:
        enqueue_activation_email(
            background_tasks,
            to_email=token.email,
            purpose=ActionTokenPurpose.ADMIN_INVITE,
            raw_token=raw_token,
            full_name=getattr(token, "full_name", None),
            role_name="Admin",
            deliver_now=True,
            raise_on_error=True,
        )
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to send invitation email. Check SMTP configuration and try again.",
        ) from exc
    db.commit()
    db.refresh(token)
    return token


def create_admin_invitation(
    db: Session,
    superadmin: User,
    email: str,
    background_tasks: BackgroundTasks,
) -> ActionToken:
    normalized_email = email.strip().lower()
    if repo.get_by_email(db, normalized_email) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already belongs to an existing account",
        )

    token, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE,
        email=normalized_email,
        role_id=RoleEnum.ADMIN.value,
        invited_by=superadmin.id,
        commit=False,
    )
    return _send_admin_invite_and_commit(db, background_tasks, token, raw_token)


def list_admin_invitations(
    db: Session,
    status_filter: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[ActionToken], int]:
    return token_repo.list_by_purpose(
        db,
        purpose=ActionTokenPurpose.ADMIN_INVITE.value,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


def resend_admin_invitation(
    db: Session,
    invitation_id: UUID,
    background_tasks: BackgroundTasks,
) -> ActionToken:
    existing = token_repo.get_by_id(db, invitation_id)
    if existing is None or existing.purpose != ActionTokenPurpose.ADMIN_INVITE.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin invitation not found")
    if existing.used_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Invitation has already been used")
    if repo.get_by_email(db, existing.email) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already belongs to an existing account",
        )

    new_token, raw_token = token_service.resend_token(db, token_id=invitation_id, commit=False)
    return _send_admin_invite_and_commit(db, background_tasks, new_token, raw_token)


def revoke_admin_invitation(db: Session, invitation_id: UUID) -> None:
    existing = token_repo.get_by_id(db, invitation_id)
    if existing is None or existing.purpose != ActionTokenPurpose.ADMIN_INVITE.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin invitation not found")
    token_service.revoke_token(db, invitation_id, commit=True)


def list_admins(db: Session, search, is_active, include_deleted, page, page_size):
    return repo.list_admins(db, search, is_active, include_deleted, page, page_size)


def get_admin(db: Session, admin_id, include_deleted: bool = False) -> User:
    user = repo.get_by_id(db, admin_id)
    if user is None or user.role_id != RoleEnum.ADMIN.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin not found")
    if user.deleted_at is not None and not include_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin not found")
    return user


def set_admin_status(db: Session, admin_id, is_active: bool) -> User:
    user = get_admin(db, admin_id, include_deleted=True)
    if user.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A deleted admin cannot be reactivated or modified",
        )
    repo.update(db, user, is_active=is_active)
    db.commit()
    db.refresh(user)
    return user


def soft_delete_admin(db: Session, admin_id) -> None:
    user = get_admin(db, admin_id, include_deleted=True)
    if user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Admin is already deleted")
    repo.update(db, user, is_active=False, deleted_at=datetime.now(timezone.utc))
    db.commit()
