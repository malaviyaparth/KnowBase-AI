from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.database.session import get_db
from app.models.auth_session import AuthSession
from app.models.membership import Membership
from app.models.user import User
from app.repositories.membership_repository import MembershipRepository
from app.repositories.user_repository import UserRepository
from app.services.session_service import active_sessions

bearer_scheme = HTTPBearer(auto_error=False)
_UNAUTHORIZED = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")


def get_current_token_payload(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _UNAUTHORIZED

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = payload.get("sub")
        token_ver = payload.get("ver")
        if not user_id or isinstance(token_ver, bool) or not isinstance(token_ver, int):
            raise _UNAUTHORIZED
        UUID(str(user_id))
        if "sid" in payload:
            UUID(str(payload["sid"]))
    except (jwt.PyJWTError, ValueError, TypeError, HTTPException):
        raise _UNAUTHORIZED

    return payload


def get_current_user(
    payload: dict = Depends(get_current_token_payload),
    db: Session = Depends(get_db),
) -> User:
    user_uuid = UUID(str(payload["sub"]))
    user = UserRepository().get_by_id(db, user_uuid)
    if user is None or not user.is_active or user.deleted_at is not None:
        raise _UNAUTHORIZED
    if payload["ver"] != user.token_version:
        raise _UNAUTHORIZED
    # Pre-migration JWTs have no session and expire without refresh.
    if "sid" in payload:
        session = db.scalar(active_sessions().where(
            AuthSession.id == UUID(payload["sid"]), AuthSession.user_id == user.id,
            AuthSession.token_version == user.token_version,
        ))
        if session is None:
            raise _UNAUTHORIZED
    return user


def get_current_membership(
    current_user: User = Depends(get_current_user),
    payload: dict = Depends(get_current_token_payload),
    db: Session = Depends(get_db),
) -> Membership:
    if current_user.role_id is not None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    org_claim = payload.get("org")
    if not org_claim:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organization selection required",
        )

    try:
        org_uuid = UUID(str(org_claim))
    except ValueError:
        raise _UNAUTHORIZED

    membership = MembershipRepository().get_active_for_user_and_org(db, current_user.id, org_uuid)
    if (
        membership is None
        or not membership.is_active
        or membership.deleted_at is not None
        or membership.organization is None
        or not membership.organization.is_active
        or membership.role is None
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    return membership


def require_platform_roles(*roles: str):
    def dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role is None or current_user.role.name not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        return current_user

    return dependency


def require_company_roles(*roles: str):
    def dependency(membership: Membership = Depends(get_current_membership)) -> Membership:
        if membership.role is None or membership.role.name not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        return membership

    return dependency


require_roles = require_platform_roles
