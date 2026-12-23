from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.role import Role
from app.models.user import User


class UserRepository:
    def get_by_id(self, db: Session, user_id: UUID) -> User | None:
        return db.scalar(select(User).outerjoin(Role).where(User.id == user_id))

    def get_by_identifier(self, db: Session, identifier: str) -> User | None:
        value = identifier.lower()
        return db.scalar(
            select(User).outerjoin(Role).where(or_(func.lower(User.username) == value, func.lower(User.email) == value))
        )

    def get_by_username(self, db: Session, username: str) -> User | None:
        return db.scalar(select(User).where(func.lower(User.username) == username.lower()))

    def get_by_email(self, db: Session, email: str) -> User | None:
        return db.scalar(select(User).where(func.lower(User.email) == email.lower()))

    def create(self, db: Session, **values) -> User:
        user = User(**values)
        db.add(user)
        db.flush()
        return user

    def update(self, db: Session, user: User, **values) -> User:
        for key, value in values.items():
            setattr(user, key, value)
        user.updated_at = datetime.now(timezone.utc)
        db.add(user)
        db.flush()
        return user

    def list_admins(
        self,
        db: Session,
        search: str | None,
        is_active: bool | None,
        include_deleted: bool,
        page: int,
        page_size: int,
    ) -> tuple[list[User], int]:
        query = select(User).join(Role).where(User.role_id == 2)
        if not include_deleted:
            query = query.where(User.deleted_at.is_(None))
        if is_active is not None:
            query = query.where(User.is_active == is_active)
        if search:
            term = f"%{search.lower()}%"
            query = query.where(or_(func.lower(User.username).like(term), func.lower(User.email).like(term), func.lower(User.full_name).like(term)))

        total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
        items = db.scalars(query.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
        return list(items), total
