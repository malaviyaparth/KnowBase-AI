from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.models.company_registration_request import CompanyRegistrationRequest
    from app.models.department import Department
    from app.models.organization import Organization
    from app.models.role import Role
    from app.models.user import User


class ActionToken(Base):
    """Single-use hashed token for invitations, activations, and password resets."""

    __tablename__ = "action_tokens"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role_id: Mapped[int | None] = mapped_column(
        SmallInteger,
        ForeignKey("roles.id", ondelete="RESTRICT"),
        nullable=True,
    )
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    registration_request_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "company_registration_requests.id",
            ondelete="RESTRICT",
            name="fk_action_tokens_reg_request_id_company_reg_requests",
        ),
        nullable=True,
    )
    invited_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    __table_args__ = (
        CheckConstraint(
            "purpose IN ('admin_invite', 'owner_activation', 'member_invite', 'password_reset')",
            name="valid_purpose",
        ),
        CheckConstraint(
            "department_id IS NULL OR organization_id IS NOT NULL",
            name="department_requires_organization",
        ),
        ForeignKeyConstraint(
            ["organization_id", "department_id"],
            ["departments.organization_id", "departments.id"],
            ondelete="RESTRICT",
            match="SIMPLE",
        ),
        Index(None, "purpose"),
        Index(None, "email"),
        Index(None, "user_id"),
        Index(None, "organization_id"),
        Index(None, "registration_request_id"),
        Index(None, "expires_at"),
    )

    role: Mapped[Role | None] = relationship("Role", lazy="select")
    organization: Mapped[Organization | None] = relationship(
        "Organization",
        foreign_keys=[organization_id],
        overlaps="department",
        lazy="select",
    )
    department: Mapped[Department | None] = relationship(
        "Department",
        foreign_keys=[organization_id, department_id],
        overlaps="organization",
        lazy="select",
    )
    user: Mapped[User | None] = relationship("User", foreign_keys=[user_id], lazy="select")
    inviter: Mapped[User | None] = relationship("User", foreign_keys=[invited_by], lazy="select")
    registration_request: Mapped[CompanyRegistrationRequest | None] = relationship(
        "CompanyRegistrationRequest",
        back_populates="action_tokens",
        lazy="select",
    )
