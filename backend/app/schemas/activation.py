from uuid import UUID

from pydantic import BaseModel, Field


class ActivationValidateRequest(BaseModel):
    token: str = Field(min_length=1)


class ActivationValidateResponse(BaseModel):
    purpose: str
    email: str
    full_name: str | None = None
    company: str | None = None
    role: str | None = None
    account_exists: bool


class ActivationCompleteRequest(BaseModel):
    token: str = Field(min_length=1)
    username: str | None = None
    full_name: str | None = None
    password: str = Field(min_length=1)


class ActivationCompleteResponse(BaseModel):
    detail: str
    purpose: str
    user_id: UUID
    email: str
    username: str
