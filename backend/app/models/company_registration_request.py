from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.constants import RegistrationStatus
from app.database.base import Base

if TYPE_CHECKING:
    from app.models.action_token import ActionToken
    from app.models.organization import Organization
    from app.models.registration_document import RegistrationDocument
    from app.models.user import User


class CompanyRegistrationRequest(Base):
    """Company onboarding request submitted before tenant provisioning."""

    __tablename__ = "company_registration_requests"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    owner_name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=RegistrationStatus.PENDING.value,
        server_default=text(f"'{RegistrationStatus.PENDING.value}'"),
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'activated', 'rejected')",
            name="valid_status",
        ),
        Index(None, "status"),
        Index(None, "email"),
        Index(None, "reviewed_by"),
        Index(None, "organization_id"),
    )

    reviewer: Mapped[User | None] = relationship("User", foreign_keys=[reviewed_by], lazy="select")
    organization: Mapped[Organization | None] = relationship(
        "Organization",
        foreign_keys=[organization_id],
        lazy="select",
    )
    documents: Mapped[list[RegistrationDocument]] = relationship(
        "RegistrationDocument",
        back_populates="request",
        lazy="select",
    )
    action_tokens: Mapped[list[ActionToken]] = relationship(
        "ActionToken",
        back_populates="registration_request",
        lazy="select",
    )
