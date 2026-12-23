from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class CompanyRequestReject(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)


class RegistrationDocumentSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    original_name: str
    size_bytes: int
    created_at: datetime


class CompanyRequestItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_name: str
    owner_name: str
    email: str
    phone: str | None = None
    status: str
    rejection_reason: str | None = None
    reviewed_by: UUID | None = None
    reviewed_at: datetime | None = None
    organization_id: UUID | None = None
    created_at: datetime
    updated_at: datetime
    documents: list[RegistrationDocumentSummary] = []


class CompanyRequestListResponse(BaseModel):
    items: list[CompanyRequestItem]
    total: int
    page: int
    page_size: int
