import logging
from datetime import datetime, timezone

import redis
from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import (
    LOGIN_RATE_LIMIT_ATTEMPTS,
    LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    REDIS_URL,
)
from app.core.security import (
    create_access_token,
    validate_password,
    verify_password,
)
from app.models.user import User
from app.repositories.user_repository import UserRepository


logger = logging.getLogger(__name__)
ALLOWED_LOGIN_ROLES = {"SuperAdmin", "Admin"}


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


def login(db: Session, identifier: str, password: str, request: Request):
    repo = UserRepository()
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

    user = repo.get_by_identifier(db, identifier)
    password_matches = verify_password(password, user.password_hash if user else None)

    failure = (
        user is None
        or not password_matches
        or not user.is_active
        or user.deleted_at is not None
        or user.role is None
        or user.role.name not in ALLOWED_LOGIN_ROLES
    )
    if failure:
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

    repo.update(db, user, last_login_at=datetime.now(timezone.utc))
    db.commit()
    token, expires_in = create_access_token(user)
    return token, expires_in, user


def change_password(db: Session, user: User, current_password: str, new_password: str):
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    try:
        validate_password(new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    if verify_password(new_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must be different from the current password")

    from app.core.security import hash_password
    repo = UserRepository()
    repo.update(db, user, password_hash=hash_password(new_password))
    db.commit()
    db.refresh(user)
    return user
