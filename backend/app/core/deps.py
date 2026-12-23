from typing import Iterable

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.database.session import get_db
from app.repositories.user_repository import UserRepository
from app.core.security import decode_access_token


bearer_scheme = HTTPBearer(auto_error=False)
_UNAUTHORIZED = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")


def get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme), db=Depends(get_db)):
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _UNAUTHORIZED

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = payload.get("sub")
        if not user_id:
            raise _UNAUTHORIZED
    except (jwt.PyJWTError, ValueError, HTTPException):
        raise _UNAUTHORIZED

    try:
        from uuid import UUID
        user_uuid = UUID(str(user_id))
    except ValueError:
        raise _UNAUTHORIZED

    user = UserRepository().get_by_id(db, user_uuid)
    if user is None or not user.is_active or user.deleted_at is not None:
        raise _UNAUTHORIZED
    if "token_version" in payload and payload["token_version"] != user.token_version:
        raise _UNAUTHORIZED
    return user


def require_roles(*roles: str):
    def dependency(current_user=Depends(get_current_user)):
        if current_user.role is None or current_user.role.name not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        return current_user
    return dependency
