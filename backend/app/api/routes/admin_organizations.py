from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import require_platform_roles
from app.database.session import get_db
from app.models.user import User
from app.schemas.organization import (
    OrganizationListItem,
    OrganizationListResponse,
    OrganizationStatusUpdate,
)
from app.services.organization_service import list_organizations, set_organization_status

router = APIRouter(prefix="/api/admin/organizations", tags=["Admin - Organizations"])
admin_or_superadmin = require_platform_roles("SuperAdmin", "Admin")


@router.get("", response_model=OrganizationListResponse)
def list_organizations_endpoint(
    is_active: bool | None = None,
    search: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    items, total = list_organizations(
        db,
        is_active=is_active,
        search=search,
        page=page,
        page_size=page_size,
    )
    return OrganizationListResponse(
        items=[OrganizationListItem.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.patch("/{id}/status", response_model=OrganizationListItem)
def set_organization_status_endpoint(
    id: UUID,
    payload: OrganizationStatusUpdate,
    _: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    return OrganizationListItem.model_validate(
        set_organization_status(db, id, payload.is_active)
    )
