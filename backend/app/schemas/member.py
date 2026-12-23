from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class MemberInviteCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=255)
    role: str
    department_id: UUID | None = None


class MemberInvitationItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    full_name: str | None = None
    purpose: str
    status: str
    role: str | None = None
    organization_id: UUID
    department_id: UUID | None = None
    invited_by: UUID | None = None
    expires_at: datetime
    used_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime


class MemberInvitationListResponse(BaseModel):
    items: list[MemberInvitationItem]
    total: int
    page: int
    page_size: int


class MemberItem(BaseModel):
    id: UUID
    user_id: UUID
    organization_id: UUID
    username: str
    email: str
    full_name: str
    role: str
    department_id: UUID | None = None
    department_name: str | None = None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class MemberListResponse(BaseModel):
    items: list[MemberItem]
    total: int
    page: int
    page_size: int


class MemberStatusUpdate(BaseModel):
    is_active: bool
