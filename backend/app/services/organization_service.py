from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.organization import Organization
from app.repositories.organization_repository import OrganizationRepository

repo = OrganizationRepository()


def list_organizations(
    db: Session,
    *,
    is_active: bool | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Organization], int]:
    return repo.list_organizations(
        db,
        is_active=is_active,
        search=search,
        page=page,
        page_size=page_size,
    )


def set_organization_status(db: Session, organization_id: UUID, is_active: bool) -> Organization:
    org = repo.get_by_id(db, organization_id)
    if org is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found",
        )
    repo.update_status(db, org, is_active)
    db.commit()
    db.refresh(org)
    return org
