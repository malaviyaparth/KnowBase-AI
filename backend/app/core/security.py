import re
from datetime import datetime, timedelta, timezone
import uuid

import bcrypt
import jwt

from app.core.config import ACCESS_TOKEN_EXPIRE_MINUTES, JWT_ALGORITHM, JWT_SECRET_KEY
from app.models.user import User


_USERNAME_RE = re.compile(r"^[A-Za-z0-9._-]{3,50}$")
_DUMMY_PASSWORD_HASH = bcrypt.hashpw(b"dummy-password-for-timing", bcrypt.gensalt()).decode()


def validate_password(password: str) -> str:
    if len(password.encode("utf-8")) > 72:
        raise ValueError("Password must not exceed 72 bytes")
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters")
    if not re.search(r"[A-Z]", password):
        raise ValueError("Password must contain at least one uppercase letter")
    if not re.search(r"[a-z]", password):
        raise ValueError("Password must contain at least one lowercase letter")
    if not re.search(r"[0-9]", password):
        raise ValueError("Password must contain at least one digit")
    if not re.search(r"[^A-Za-z0-9]", password):
        raise ValueError("Password must contain at least one special character")
    return password


def validate_username(username: str) -> str:
    if not _USERNAME_RE.fullmatch(username):
        raise ValueError("Username must be 3-50 characters and contain only letters, digits, dots, underscores or hyphens")
    return username


def hash_password(password: str) -> str:
    validate_password(password)
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str | None) -> bool:
    target_hash = password_hash or _DUMMY_PASSWORD_HASH
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], target_hash.encode("utf-8")
        )
    except (ValueError, TypeError):
        return False


def create_access_token(
    user: User, organization_id: uuid.UUID | None = None, *, session_id: uuid.UUID | None = None
) -> tuple[str, int]:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload: dict[str, object] = {
        "sub": str(user.id),
        "ver": user.token_version,
        "iat": now,
        "exp": expires,
    }
    if session_id is not None:
        payload["sid"] = str(session_id)
        payload["jti"] = str(uuid.uuid4())
    if organization_id is not None:
        payload["org"] = str(organization_id)
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM), int((expires - now).total_seconds())


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
