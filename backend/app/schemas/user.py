from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    email: EmailStr
    full_name: str
    role: str | None = None
    organization_id: UUID | None = None
    department_id: UUID | None = None


class AdminCreate(BaseModel):
    username: str
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=255)
    password: str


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
