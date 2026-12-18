from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_password, validate_password, validate_username
from app.models.user import User
from app.repositories.user_repository import UserRepository


repo = UserRepository()


def create_admin(db: Session, superadmin: User, username: str, email: str, full_name: str, password: str) -> User:
    try:
        validate_username(username)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    try:
        validate_password(password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    username = username.lower()
    email = email.lower()
    if repo.get_by_username(db, username):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username already exists")
    if repo.get_by_email(db, email):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")

    try:
        user = repo.create(
            db,
            username=username,
            email=email,
            full_name=full_name.strip(),
            password_hash=hash_password(password),
            role_id=2,
            organization_id=None,
            department_id=None,
            is_active=True,
            created_by=superadmin.id,
        )
        db.commit()
        db.refresh(user)
        return user
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username or email already exists")


def list_admins(db: Session, search, is_active, include_deleted, page, page_size):
    return repo.list_admins(db, search, is_active, include_deleted, page, page_size)


def get_admin(db: Session, admin_id, include_deleted: bool = False) -> User:
    user = repo.get_by_id(db, admin_id)
    if user is None or user.role_id != 2:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin not found")
    if user.deleted_at is not None and not include_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin not found")
    return user


def set_admin_status(db: Session, admin_id, is_active: bool) -> User:
    user = get_admin(db, admin_id, include_deleted=True)
    if user.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A deleted admin cannot be reactivated or modified")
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
