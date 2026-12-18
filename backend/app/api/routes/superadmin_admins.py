from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.database.session import get_db
from app.models.user import User
from app.schemas.user import AdminCreate, AdminListItem, AdminListResponse, AdminStatusUpdate
from app.services.admin_service import create_admin, get_admin, list_admins, set_admin_status, soft_delete_admin


router = APIRouter(prefix="/api/superadmin/admins", tags=["SuperAdmin - Admin Management"])
superadmin_only = require_roles("SuperAdmin")


def _admin_item(user: User) -> AdminListItem:
    return AdminListItem(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name,
        organization_id=user.organization_id,
        department_id=user.department_id,
        is_active=user.is_active,
        deleted_at=user.deleted_at,
        created_at=user.created_at,
        updated_at=user.updated_at,
        last_login_at=user.last_login_at,
    )


@router.post("/", response_model=AdminListItem, status_code=201)
def create_admin_endpoint(
    payload: AdminCreate,
    superadmin: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    user = create_admin(db, superadmin, payload.username, payload.email, payload.full_name, payload.password)
    return _admin_item(user)


@router.get("/", response_model=AdminListResponse)
def list_admins_endpoint(
    search: str | None = None,
    is_active: bool | None = None,
    include_deleted: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    items, total = list_admins(db, search, is_active, include_deleted, page, page_size)
    return AdminListResponse(items=[_admin_item(item) for item in items], total=total, page=page, page_size=page_size)


@router.get("/{id}", response_model=AdminListItem)
def get_admin_endpoint(
    id: UUID,
    include_deleted: bool = False,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    return _admin_item(get_admin(db, id, include_deleted))


@router.patch("/{id}/status", response_model=AdminListItem)
def set_status_endpoint(
    id: UUID,
    payload: AdminStatusUpdate,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    return _admin_item(set_admin_status(db, id, payload.is_active))


@router.delete("/{id}", status_code=204)
def delete_admin_endpoint(
    id: UUID,
    _: User = Depends(superadmin_only),
    db: Session = Depends(get_db),
):
    soft_delete_admin(db, id)
    return Response(status_code=204)
