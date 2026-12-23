import re
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.organization import Organization

_NON_SLUG_RE = re.compile(r"[^a-z0-9]+")


def slugify_company_name(name: str) -> str:
    slug = _NON_SLUG_RE.sub("-", name.strip().lower()).strip("-")
    return (slug[:42].rstrip("-")) or "org"


class OrganizationRepository:
    """Queries and persistence helpers for Organization entities."""

    def get_by_id(self, db: Session, organization_id: UUID) -> Organization | None:
        return db.get(Organization, organization_id)

    def get_by_code(self, db: Session, code: str) -> Organization | None:
        return db.scalar(select(Organization).where(func.lower(Organization.code) == code.lower()))

    def generate_unique_code(self, db: Session, company_name: str) -> str:
        base = slugify_company_name(company_name)
        candidate = base
        suffix = 2
        while self.get_by_code(db, candidate) is not None:
            suffix_str = f"-{suffix}"
            candidate = f"{base[: 50 - len(suffix_str)].rstrip('-')}{suffix_str}"
            suffix += 1
        return candidate

    def create(self, db: Session, **values) -> Organization:
        org = Organization(**values)
        db.add(org)
        db.flush()
        return org

    def update_status(self, db: Session, org: Organization, is_active: bool) -> Organization:
        org.is_active = is_active
        org.updated_at = datetime.now(timezone.utc)
        db.add(org)
        db.flush()
        return org

    def list_organizations(
        self,
        db: Session,
        *,
        is_active: bool | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Organization], int]:
        stmt = select(Organization)
        if is_active is not None:
            stmt = stmt.where(Organization.is_active.is_(is_active))
        if search:
            term = f"%{search.strip().lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(Organization.name).like(term),
                    func.lower(Organization.code).like(term),
                )
            )

        total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = db.scalars(
            stmt.order_by(Organization.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(items), total
