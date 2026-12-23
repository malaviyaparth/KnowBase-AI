from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.department import Department


class DepartmentRepository:
    """Organization-scoped queries for Department entities."""

    def get_by_id_for_org(
        self,
        db: Session,
        organization_id: UUID,
        department_id: UUID,
    ) -> Department | None:
        stmt = select(Department).where(
            Department.id == department_id,
            Department.organization_id == organization_id,
        )
        return db.scalar(stmt)

    def get_by_name_for_org(
        self,
        db: Session,
        organization_id: UUID,
        name: str,
        *,
        exclude_id: UUID | None = None,
    ) -> Department | None:
        stmt = select(Department).where(
            Department.organization_id == organization_id,
            func.lower(Department.name) == name.lower(),
        )
        if exclude_id is not None:
            stmt = stmt.where(Department.id != exclude_id)
        return db.scalar(stmt)

    def create(self, db: Session, **values) -> Department:
        dept = Department(**values)
        db.add(dept)
        db.flush()
        return dept

    def update(self, db: Session, dept: Department, **values) -> Department:
        for key, value in values.items():
            setattr(dept, key, value)
        dept.updated_at = datetime.now(timezone.utc)
        db.add(dept)
        db.flush()
        return dept

    def list_for_org(
        self,
        db: Session,
        organization_id: UUID,
        *,
        only_department_id: UUID | None = None,
        empty: bool = False,
        is_active: bool | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Department], int]:
        if empty:
            return [], 0

        stmt = select(Department).where(Department.organization_id == organization_id)
        if only_department_id is not None:
            stmt = stmt.where(Department.id == only_department_id)
        if is_active is not None:
            stmt = stmt.where(Department.is_active.is_(is_active))
        if search:
            term = f"%{search.strip().lower()}%"
            stmt = stmt.where(func.lower(Department.name).like(term))

        total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = db.scalars(
            stmt.order_by(Department.name.asc(), Department.created_at.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(items), total
