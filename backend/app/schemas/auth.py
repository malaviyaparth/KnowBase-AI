from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.user import UserResponse


class MembershipSummary(BaseModel):
    organization_id: UUID
    name: str
    role: str
    department_id: UUID | None = None


class LoginRequest(BaseModel):
    identifier: str = Field(min_length=1, max_length=255)
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse
    memberships: list[MembershipSummary] = []


class SelectCompanyRequest(BaseModel):
    organization_id: UUID


class SelectCompanyResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    membership: MembershipSummary


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
