from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.membership import Membership
from app.models.organization import Organization
from app.models.role import Role


class MembershipRepository:
    """Queries for active, organization-scoped user memberships."""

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
