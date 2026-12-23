from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.constants import RoleEnum
from app.models.department import Department
from app.models.membership import Membership
from app.repositories.department_repository import DepartmentRepository
from app.schemas.department import DepartmentUpdate

repo = DepartmentRepository()


def ensure_department_accepts_members(
    db: Session,
    organization_id: UUID,
    department_id: UUID,
) -> Department:
    """Verify a department belongs to the organization and is active for new members."""
    dept = repo.get_by_id_for_org(db, organization_id, department_id)
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department not found",
        )
    if not dept.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Department is inactive and cannot accept new members",
        )
    return dept


def create_department(
    db: Session,
    membership: Membership,
    name: str,
    description: str | None = None,
) -> Department:
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Department name is required",
        )

    if repo.get_by_name_for_org(db, membership.organization_id, clean_name) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Department name already exists in this organization",
        )

    clean_description = description.strip() if description and description.strip() else None
    try:
        dept = repo.create(
            db,
            organization_id=membership.organization_id,
            name=clean_name,
            description=clean_description,
            is_active=True,
        )
        db.commit()
        db.refresh(dept)
        return dept
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Department name already exists in this organization",
        )


def list_departments(
    db: Session,
    membership: Membership,
    *,
    is_active: bool | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Department], int]:
    is_manager = membership.role_id == RoleEnum.MANAGER.value
    return repo.list_for_org(
        db,
        membership.organization_id,
        only_department_id=membership.department_id if is_manager else None,
        empty=(is_manager and membership.department_id is None),
        is_active=is_active,
        search=search,
        page=page,
        page_size=page_size,
    )


def get_department(db: Session, membership: Membership, department_id: UUID) -> Department:
    dept = repo.get_by_id_for_org(db, membership.organization_id, department_id)
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department not found",
        )
    if membership.role_id == RoleEnum.MANAGER.value and membership.department_id != dept.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return dept


def update_department(
    db: Session,
    membership: Membership,
    department_id: UUID,
    payload: DepartmentUpdate,
) -> Department:
    dept = repo.get_by_id_for_org(db, membership.organization_id, department_id)
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department not found",
        )

    updates: dict[str, object] = {}
    if "name" in payload.model_fields_set:
        if payload.name is None or not payload.name.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Department name cannot be empty",
            )
        clean_name = payload.name.strip()
        if (
            repo.get_by_name_for_org(
                db,
                membership.organization_id,
                clean_name,
                exclude_id=dept.id,
            )
            is not None
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Department name already exists in this organization",
            )
        updates["name"] = clean_name

    if "description" in payload.model_fields_set:
        updates["description"] = (
            payload.description.strip()
            if payload.description and payload.description.strip()
            else None
        )

    if not updates:
        return dept

    try:
        repo.update(db, dept, **updates)
        db.commit()
        db.refresh(dept)
        return dept
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Department name already exists in this organization",
        )


def set_department_status(
    db: Session,
    membership: Membership,
    department_id: UUID,
    is_active: bool,
) -> Department:
    dept = repo.get_by_id_for_org(db, membership.organization_id, department_id)
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department not found",
        )
    repo.update(db, dept, is_active=is_active)
    db.commit()
    db.refresh(dept)
    return dept
