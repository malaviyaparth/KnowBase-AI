import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import FRONTEND_URL, INVITE_EXPIRE_HOURS
from app.core.constants import ActionTokenPurpose
from app.models.action_token import ActionToken
from app.repositories.action_token_repository import ActionTokenRepository

INVALID_TOKEN_MESSAGE = "Invalid or expired link"
_repo = ActionTokenRepository()


def generate_raw_token() -> str:
    """Generate a cryptographically secure URL-safe raw token."""
    return secrets.token_urlsafe(32)


def hash_token(raw_token: str) -> str:
    """Compute the SHA-256 hex digest of a raw token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def build_activation_link(raw_token: str, frontend_url: str | None = None) -> str:
    """Build the frontend activation URL using a fragment token."""
    base_url = (frontend_url or FRONTEND_URL).rstrip("/")
    return f"{base_url}/activate#token={raw_token}"


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _ensure_usable(token: ActionToken | None, now: datetime) -> ActionToken:
    if token is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_TOKEN_MESSAGE)
    if token.used_at is not None or token.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_TOKEN_MESSAGE)
    if _as_utc(token.expires_at) <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_TOKEN_MESSAGE)
    return token


def create_token(
    db: Session,
    *,
    purpose: ActionTokenPurpose | str,
    email: str,
    full_name: str | None = None,
    role_id: int | None = None,
    organization_id: UUID | None = None,
    department_id: UUID | None = None,
    user_id: UUID | None = None,
    registration_request_id: UUID | None = None,
    invited_by: UUID | None = None,
    expire_hours: int | None = None,
    commit: bool = False,
) -> tuple[ActionToken, str]:
    """Revoke prior unused tokens for the same target and issue a new hashed token."""
    purpose_value = ActionTokenPurpose(purpose).value
    normalized_email = email.strip().lower()
    now = datetime.now(timezone.utc)
    ttl_hours = expire_hours if expire_hours is not None else INVITE_EXPIRE_HOURS

    _repo.revoke_active_for_target(
        db,
        email=normalized_email,
        purpose=purpose_value,
        organization_id=organization_id,
        revoked_at=now,
    )

    raw_token = generate_raw_token()
    token = _repo.create(
        db,
        purpose=purpose_value,
        email=normalized_email,
        token_hash=hash_token(raw_token),
        full_name=full_name.strip() if full_name else None,
        role_id=role_id,
        organization_id=organization_id,
        department_id=department_id,
        user_id=user_id,
        registration_request_id=registration_request_id,
        invited_by=invited_by,
        expires_at=now + timedelta(hours=ttl_hours),
    )

    if commit:
        db.commit()
        db.refresh(token)

    return token, raw_token


def validate_token(db: Session, raw_token: str) -> ActionToken:
    """Validate a raw token without consuming it."""
    candidate = raw_token.strip() if raw_token else ""
    if not candidate:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_TOKEN_MESSAGE)

    now = datetime.now(timezone.utc)
    token = _repo.get_by_token_hash(db, hash_token(candidate), for_update=False)
    return _ensure_usable(token, now)


def consume_token(db: Session, raw_token: str) -> ActionToken:
    """Lock and atomically mark a token as used within the active transaction."""
    candidate = raw_token.strip() if raw_token else ""
    if not candidate:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_TOKEN_MESSAGE)

    now = datetime.now(timezone.utc)
    token = _repo.get_by_token_hash(db, hash_token(candidate), for_update=True)
    usable = _ensure_usable(token, now)

    updated_rows = _repo.mark_used_atomic(db, usable.id, used_at=now, now=now)
    if updated_rows != 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_TOKEN_MESSAGE)

    usable.used_at = now
    return usable


def revoke_token(db: Session, token_id: UUID, *, commit: bool = False) -> ActionToken:
    """Revoke a specific unused action token."""
    token = _repo.get_by_id(db, token_id, for_update=True)
    if token is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Token not found")
    if token.used_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Token has already been used")
    if token.revoked_at is None:
        token.revoked_at = datetime.now(timezone.utc)
        db.flush()
    if commit:
        db.commit()
        db.refresh(token)
    return token


def revoke_active_tokens(
    db: Session,
    *,
    email: str,
    purpose: ActionTokenPurpose | str,
    organization_id: UUID | None = None,
    commit: bool = False,
) -> int:
    """Revoke all unused, unrevoked tokens matching email, purpose, and company."""
    purpose_value = ActionTokenPurpose(purpose).value
    revoked_count = _repo.revoke_active_for_target(
        db,
        email=email.strip().lower(),
        purpose=purpose_value,
        organization_id=organization_id,
        revoked_at=datetime.now(timezone.utc),
    )
    if commit:
        db.commit()
    return revoked_count


def resend_token(
    db: Session,
    *,
    token_id: UUID | None = None,
    email: str | None = None,
    purpose: ActionTokenPurpose | str | None = None,
    organization_id: UUID | None = None,
    expire_hours: int | None = None,
    commit: bool = False,
) -> tuple[ActionToken, str]:
    """Revoke the prior token and issue a fresh replacement with identical context."""
    existing: ActionToken | None = None
    if token_id is not None:
        existing = _repo.get_by_id(db, token_id, for_update=True)
    elif email is not None and purpose is not None:
        existing = _repo.get_latest_for_target(
            db,
            email=email.strip().lower(),
            purpose=ActionTokenPurpose(purpose).value,
            organization_id=organization_id,
        )
    else:
        raise ValueError("Either token_id or (email and purpose) must be provided")

    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Token not found")
    if existing.used_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Token has already been used")

    return create_token(
        db,
        purpose=existing.purpose,
        email=existing.email,
        full_name=existing.full_name,
        role_id=existing.role_id,
        organization_id=existing.organization_id,
        department_id=existing.department_id,
        user_id=existing.user_id,
        registration_request_id=existing.registration_request_id,
        invited_by=existing.invited_by,
        expire_hours=expire_hours,
        commit=commit,
    )
