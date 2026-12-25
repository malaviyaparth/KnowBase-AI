from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    email: EmailStr
    full_name: str
    role: str | None = None
    organization_id: UUID | None = None
    department_id: UUID | None = None


class ProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=1, max_length=255)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        clean_value = value.strip()
        if not clean_value:
            raise ValueError("Full name is required")
        return clean_value


class AdminInviteCreate(BaseModel):
    email: EmailStr


class AdminInvitationItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: EmailStr
    purpose: str
    status: str
    role_id: int | None = None
    invited_by: UUID | None = None
    expires_at: datetime
    used_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime


class AdminInvitationListResponse(BaseModel):
    items: list[AdminInvitationItem]
    total: int
    page: int
    page_size: int


class AdminStatusUpdate(BaseModel):
    is_active: bool


class AdminListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    email: EmailStr
    full_name: str
    role: str | None = None
    organization_id: UUID | None = None
    department_id: UUID | None = None
    is_active: bool
    deleted_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    last_login_at: datetime | None = None


class AdminListResponse(BaseModel):
    items: list[AdminListItem]
    total: int
    page: int
    page_size: int
