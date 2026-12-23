from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.department import Department
from app.models.membership import Membership
from app.models.organization import Organization
from app.models.role import Role
from app.models.user import User


class MembershipRepository:
    """Queries for organization-scoped user memberships."""

    def list_active_for_user(self, db: Session, user_id: UUID) -> list[Membership]:
        stmt = (
            select(Membership)
            .join(Organization, Membership.organization_id == Organization.id)
            .join(Role, Membership.role_id == Role.id)
            .options(joinedload(Membership.organization), joinedload(Membership.role))
            .where(
                Membership.user_id == user_id,
                Membership.is_active.is_(True),
                Membership.deleted_at.is_(None),
                Organization.is_active.is_(True),
            )
            .order_by(Organization.name.asc(), Membership.created_at.asc())
        )
        return list(db.scalars(stmt).all())

    def get_active_for_user_and_org(
        self,
        db: Session,
        user_id: UUID,
        organization_id: UUID,
    ) -> Membership | None:
        stmt = (
            select(Membership)
            .join(Organization, Membership.organization_id == Organization.id)
            .join(Role, Membership.role_id == Role.id)
            .options(joinedload(Membership.organization), joinedload(Membership.role))
            .where(
                Membership.user_id == user_id,
                Membership.organization_id == organization_id,
                Membership.is_active.is_(True),
                Membership.deleted_at.is_(None),
                Organization.is_active.is_(True),
            )
        )
        return db.scalar(stmt)

    def get_by_user_and_org(
        self,
        db: Session,
        user_id: UUID,
        organization_id: UUID,
    ) -> Membership | None:
        stmt = select(Membership).where(
            Membership.user_id == user_id,
            Membership.organization_id == organization_id,
        )
        return db.scalar(stmt)

    def get_by_id_for_org(
        self,
        db: Session,
        organization_id: UUID,
        membership_id: UUID,
    ) -> Membership | None:
        stmt = (
            select(Membership)
            .join(User, Membership.user_id == User.id)
            .join(Role, Membership.role_id == Role.id)
            .outerjoin(Department, Membership.department_id == Department.id)
            .options(
                joinedload(Membership.user),
                joinedload(Membership.role),
                joinedload(Membership.department),
            )
            .where(
                Membership.id == membership_id,
                Membership.organization_id == organization_id,
                Membership.deleted_at.is_(None),
            )
        )
        return db.scalar(stmt)

    def list_for_org(
        self,
        db: Session,
        organization_id: UUID,
        *,
        allowed_role_ids: tuple[int, ...] | None = None,
        only_department_id: UUID | None = None,
        empty: bool = False,
        search: str | None = None,
        role_id: int | None = None,
        department_id: UUID | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Membership], int]:
        if empty:
            return [], 0

        stmt = (
            select(Membership)
            .join(User, Membership.user_id == User.id)
            .join(Role, Membership.role_id == Role.id)
            .outerjoin(Department, Membership.department_id == Department.id)
            .options(
                joinedload(Membership.user),
                joinedload(Membership.role),
                joinedload(Membership.department),
            )
            .where(
                Membership.organization_id == organization_id,
                Membership.deleted_at.is_(None),
            )
        )
        if allowed_role_ids is not None:
            stmt = stmt.where(Membership.role_id.in_(allowed_role_ids))
        if only_department_id is not None:
            stmt = stmt.where(Membership.department_id == only_department_id)
        if role_id is not None:
            stmt = stmt.where(Membership.role_id == role_id)
        if department_id is not None:
            stmt = stmt.where(Membership.department_id == department_id)
        if is_active is not None:
            stmt = stmt.where(Membership.is_active.is_(is_active))
        if search:
            term = f"%{search.strip().lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(User.username).like(term),
                    func.lower(User.email).like(term),
                    func.lower(User.full_name).like(term),
                )
            )

        total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = db.scalars(
            stmt.order_by(Membership.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(items), total

    def update(self, db: Session, membership: Membership, **values) -> Membership:
        for key, value in values.items():
            setattr(membership, key, value)
        membership.updated_at = datetime.now(timezone.utc)
        db.add(membership)
        db.flush()
        return membership
