from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class OrganizationListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    code: str
    description: str | None = None
    is_active: bool
    created_by: UUID | None = None
    created_at: datetime
    updated_at: datetime


class OrganizationListResponse(BaseModel):
    items: list[OrganizationListItem]
    total: int
    page: int
    page_size: int


class OrganizationStatusUpdate(BaseModel):
    is_active: bool
