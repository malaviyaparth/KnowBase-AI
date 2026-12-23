from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import require_company_roles
from app.database.session import get_db
from app.models.membership import Membership
from app.schemas.department import (
    DepartmentCreate,
    DepartmentItem,
    DepartmentListResponse,
    DepartmentStatusUpdate,
    DepartmentUpdate,
)
from app.services.department_service import (
    create_department,
    get_department,
    list_departments,
    set_department_status,
    update_department,
)

router = APIRouter(prefix="/api/departments", tags=["Departments"])
owner_or_hr = require_company_roles("CompanyOwner", "HR")
dept_readers = require_company_roles("CompanyOwner", "HR", "Manager")


@router.post("", response_model=DepartmentItem, status_code=201)
def create_department_endpoint(
    payload: DepartmentCreate,
    membership: Membership = Depends(owner_or_hr),
    db: Session = Depends(get_db),
):
    return DepartmentItem.model_validate(
        create_department(db, membership, payload.name, payload.description)
    )


@router.get("", response_model=DepartmentListResponse)
def list_departments_endpoint(
    is_active: bool | None = None,
    search: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    membership: Membership = Depends(dept_readers),
    db: Session = Depends(get_db),
):
    items, total = list_departments(
        db,
        membership,
        is_active=is_active,
        search=search,
        page=page,
        page_size=page_size,
    )
    return DepartmentListResponse(
        items=[DepartmentItem.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{id}", response_model=DepartmentItem)
def get_department_endpoint(
    id: UUID,
    membership: Membership = Depends(dept_readers),
    db: Session = Depends(get_db),
):
    return DepartmentItem.model_validate(get_department(db, membership, id))


@router.patch("/{id}", response_model=DepartmentItem)
def update_department_endpoint(
    id: UUID,
    payload: DepartmentUpdate,
    membership: Membership = Depends(owner_or_hr),
    db: Session = Depends(get_db),
):
    return DepartmentItem.model_validate(update_department(db, membership, id, payload))


@router.patch("/{id}/status", response_model=DepartmentItem)
def set_department_status_endpoint(
    id: UUID,
    payload: DepartmentStatusUpdate,
    membership: Membership = Depends(owner_or_hr),
    db: Session = Depends(get_db),
):
    return DepartmentItem.model_validate(
        set_department_status(db, membership, id, payload.is_active)
    )
