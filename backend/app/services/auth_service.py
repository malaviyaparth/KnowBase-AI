import logging
from datetime import datetime, timezone
from uuid import UUID

import redis
from fastapi import BackgroundTasks, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core import config
from app.core.config import (
    LOGIN_RATE_LIMIT_ATTEMPTS,
    LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    REDIS_URL,
)
from app.core.constants import PLATFORM_ROLE_IDS, ActionTokenPurpose
from app.core.security import (
    create_access_token,
    hash_password,
    validate_password,
    verify_password,
)
from app.models.membership import Membership
from app.models.user import User
from app.repositories.membership_repository import MembershipRepository
from app.repositories.user_repository import UserRepository
from app.schemas.activation import ActivationCompleteRequest
from app.services import token_service
from app.services.activation_service import PasswordResetHandler
from app.services.email_service import enqueue_activation_email

logger = logging.getLogger(__name__)


def _redis_client():
    if not REDIS_URL:
        return None
    try:
        client = redis.Redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=1, socket_timeout=1)
        client.ping()
        return client
    except Exception as exc:
        logger.warning("Redis unavailable for login rate limiting: %s", exc.__class__.__name__)
        return None


def _failure_key(client_ip: str, identifier: str) -> str:
    return f"login:{client_ip}:{identifier.lower()}"


def login(
    db: Session,
    identifier: str,
    password: str,
    request: Request,
) -> tuple[str, int, User, list[Membership]]:
    user_repo = UserRepository()
    membership_repo = MembershipRepository()
    client_ip = request.client.host if request.client else "unknown"
    key = _failure_key(client_ip, identifier)

    redis_client = _redis_client()
    if redis_client:
        try:
            current = redis_client.get(key)
            if current and int(current) >= LOGIN_RATE_LIMIT_ATTEMPTS:
                ttl = redis_client.ttl(key)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many login attempts",
                    headers={"Retry-After": str(ttl if ttl and ttl > 0 else LOGIN_RATE_LIMIT_WINDOW_SECONDS)},
                )
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("Redis unavailable while checking login limit: %s", exc.__class__.__name__)

    user = user_repo.get_by_identifier(db, identifier)
    password_matches = verify_password(password, user.password_hash if user else None)

    account_ok = (
        user is not None
        and password_matches
        and user.is_active
        and user.deleted_at is None
    )

    memberships: list[Membership] = []
    selected_org_id: UUID | None = None
    authorized = False

    if account_ok and user is not None:
        if user.role_id in PLATFORM_ROLE_IDS and user.role is not None:
            authorized = True
        elif user.role_id is None:
            memberships = membership_repo.list_active_for_user(db, user.id)
            if memberships:
                authorized = True
                if len(memberships) == 1:
                    selected_org_id = memberships[0].organization_id

    if not authorized or user is None:
        if redis_client:
            try:
                count = redis_client.incr(key)
                if count == 1:
                    redis_client.expire(key, LOGIN_RATE_LIMIT_WINDOW_SECONDS)
                if count >= LOGIN_RATE_LIMIT_ATTEMPTS:
                    ttl = redis_client.ttl(key)
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail="Too many login attempts",
                        headers={"Retry-After": str(ttl if ttl and ttl > 0 else LOGIN_RATE_LIMIT_WINDOW_SECONDS)},
                    )
            except HTTPException:
                raise
            except Exception as exc:
                logger.warning("Redis unavailable while recording failed login: %s", exc.__class__.__name__)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    if redis_client:
        try:
            redis_client.delete(key)
        except Exception as exc:
            logger.warning("Redis unavailable while clearing login limit: %s", exc.__class__.__name__)

    user_repo.update(db, user, last_login_at=datetime.now(timezone.utc))
    db.commit()
    token, expires_in = create_access_token(user, organization_id=selected_org_id)
    return token, expires_in, user, memberships


def select_company(db: Session, user: User, organization_id: UUID) -> tuple[str, int, Membership]:
    if user.role_id is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Platform accounts cannot select an organization",
        )

    membership = MembershipRepository().get_active_for_user_and_org(db, user.id, organization_id)
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this organization",
        )

    token, expires_in = create_access_token(user, organization_id=membership.organization_id)
    return token, expires_in, membership


def update_profile(db: Session, user: User, full_name: str) -> User:
    updated_user = UserRepository().update(db, user, full_name=full_name.strip())
    db.commit()
    db.refresh(updated_user)
    return updated_user


def change_password(db: Session, user: User, current_password: str, new_password: str) -> User:
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    try:
        validate_password(new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    if verify_password(new_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from the current password",
        )

    user_repo = UserRepository()
    user_repo.update(
        db,
        user,
        password_hash=hash_password(new_password),
        token_version=user.token_version + 1,
    )
    db.commit()
    db.refresh(user)
    return user


FORGOT_PASSWORD_RESPONSE = "If an account with that email exists, a password reset link has been sent"


def _enforce_forgot_password_rate_limit(request: Request, normalized_email: str) -> None:
    client = _redis_client()
    if client is None:
        return

    client_ip = request.client.host if request.client else "unknown"
    keys = (
        f"forgot_password:ip:{client_ip}",
        f"forgot_password:email:{normalized_email}",
    )
    limit = config.FORGOT_PASSWORD_RATE_LIMIT_ATTEMPTS
    window = config.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS

    try:
        for key in keys:
            current = client.get(key)
            if current and int(current) >= limit:
                ttl = client.ttl(key)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many password reset requests",
                    headers={"Retry-After": str(ttl if ttl and ttl > 0 else window)},
                )

        for key in keys:
            count = client.incr(key)
            if count == 1:
                client.expire(key, window)
            if count > limit:
                ttl = client.ttl(key)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many password reset requests",
                    headers={"Retry-After": str(ttl if ttl and ttl > 0 else window)},
                )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Redis unavailable while checking forgot-password limit: %s", exc.__class__.__name__)


def forgot_password(
    db: Session,
    email: str,
    request: Request,
    background_tasks: BackgroundTasks,
) -> str:
    normalized_email = email.strip().lower()
    _enforce_forgot_password_rate_limit(request, normalized_email)

    user = UserRepository().get_by_email(db, normalized_email)
    if user is not None and user.is_active and user.deleted_at is None:
        token, raw_token = token_service.create_token(
            db,
            purpose=ActionTokenPurpose.PASSWORD_RESET,
            email=user.email,
            full_name=user.full_name,
            user_id=user.id,
            expire_hours=config.PASSWORD_RESET_EXPIRE_HOURS,
            commit=True,
        )
        enqueue_activation_email(
            background_tasks,
            to_email=token.email,
            purpose=ActionTokenPurpose.PASSWORD_RESET,
            raw_token=raw_token,
            full_name=user.full_name,
            expire_hours=config.PASSWORD_RESET_EXPIRE_HOURS,
        )

    return FORGOT_PASSWORD_RESPONSE


def reset_password(db: Session, raw_token: str, new_password: str) -> User:
    try:
        token = token_service.consume_token(db, raw_token)
        if token.purpose != ActionTokenPurpose.PASSWORD_RESET.value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=token_service.INVALID_TOKEN_MESSAGE,
            )

        user_repo = UserRepository()
        user = (
            user_repo.get_by_id(db, token.user_id)
            if token.user_id is not None
            else user_repo.get_by_email(db, token.email)
        )
        if user is not None and user.email.lower() != token.email.lower():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=token_service.INVALID_TOKEN_MESSAGE,
            )

        updated = PasswordResetHandler().handle(
            db,
            token,
            ActivationCompleteRequest(token=raw_token, password=new_password),
            user,
        )
        db.commit()
        db.refresh(updated)
        return updated
    except Exception:
        db.rollback()
        raise
