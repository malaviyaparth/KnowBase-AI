from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException, Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core import config
from app.core.constants import PLATFORM_ROLE_IDS
from app.models.auth_session import AuthSession
from app.models.membership import Membership
from app.models.user import User
from app.repositories.membership_repository import MembershipRepository
from app.repositories.user_repository import UserRepository
from app.services.token_service import generate_raw_token, hash_token

COOKIE = "kb_refresh"
COOKIE_PATH = "/api/auth"


def check_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin is not None and origin != config.AUTH_ORIGIN:
        raise HTTPException(403, "Untrusted origin")
    if origin is None and request.headers.get("sec-fetch-site") in {"cross-site", "same-site"}:
        raise HTTPException(403, "Untrusted origin")


def clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path=COOKIE_PATH, secure=config.COOKIE_SECURE,
                           httponly=True, samesite="lax")


def _rotate(db: Session, session: AuthSession, response: Response) -> None:
    raw = generate_raw_token()
    session.refresh_hash = hash_token(raw)
    # SQLite returns naive UTC timestamps in tests.
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    response.set_cookie(COOKIE, raw, expires=expires, path=COOKIE_PATH,
                        secure=config.COOKIE_SECURE, httponly=True, samesite="lax")


def start_session(db: Session, user: User, org: UUID | None, response: Response) -> AuthSession:
    session = AuthSession(
        user_id=user.id, organization_id=org, token_version=user.token_version,
        expires_at=datetime.now(timezone.utc) + timedelta(days=config.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(session)
    _rotate(db, session, response)
    return session


def active_sessions():
    return select(AuthSession).where(
        AuthSession.revoked_at.is_(None), AuthSession.expires_at > datetime.now(timezone.utc)
    )


def refresh_session(
    db: Session, request: Request, response: Response
) -> tuple[AuthSession, User, list[Membership]]:
    raw = request.cookies.get(COOKIE)
    invalid = HTTPException(401, "Invalid session")
    if not raw:
        raise invalid
    # PostgreSQL rechecks the old hash after acquiring the row lock.
    session = db.scalar(active_sessions().where(AuthSession.refresh_hash == hash_token(raw)).with_for_update())
    if session is None:
        raise invalid
    user = UserRepository().get_by_id(db, session.user_id)
    if not user or not user.is_active or user.deleted_at or user.token_version != session.token_version:
        raise invalid

    memberships = []
    if user.role_id is None:
        memberships = MembershipRepository().list_active_for_user(db, user.id)
        if not memberships or (session.organization_id and not any(
            m.organization_id == session.organization_id for m in memberships
        )):
            raise invalid
        if session.organization_id is None and len(memberships) == 1:
            session.organization_id = memberships[0].organization_id
    elif user.role_id not in PLATFORM_ROLE_IDS or not user.role or session.organization_id:
        raise invalid

    _rotate(db, session, response)
    return session, user, memberships


def logout(db: Session, request: Request, response: Response) -> None:
    raw = request.cookies.get(COOKIE)
    if raw:
        db.execute(update(AuthSession).where(
            AuthSession.refresh_hash == hash_token(raw), AuthSession.revoked_at.is_(None)
        ).values(revoked_at=datetime.now(timezone.utc)))
        db.commit()
    clear_cookie(response)


def logout_all(db: Session, user: User) -> None:
    db.execute(update(User).where(User.id == user.id).values(token_version=User.token_version + 1))
    db.execute(update(AuthSession).where(
        AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None)
    ).values(revoked_at=datetime.now(timezone.utc)))
    db.commit()
