from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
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

from app.core.constants import RoleEnum
from app.database.base import Base

if TYPE_CHECKING:
    from app.models.department import Department
    from app.models.organization import Organization
    from app.models.role import Role


class User(Base):
    """Platform and organization user account entity."""

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    username: Mapped[str] = mapped_column(String(50), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role_id: Mapped[int] = mapped_column(
        SmallInteger,
        ForeignKey("roles.id", ondelete="RESTRICT"),
        nullable=False,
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
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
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
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    __table_args__ = (
        Index("uq_users_lower_username", func.lower(username), unique=True),
        Index("uq_users_lower_email", func.lower(email), unique=True),
        Index(
            "uq_users_single_superadmin",
            "role_id",
            unique=True,
            postgresql_where=text(f"role_id = {RoleEnum.SUPER_ADMIN.value}"),
        ),
        CheckConstraint(
            f"(role_id NOT IN ({RoleEnum.SUPER_ADMIN.value}, {RoleEnum.ADMIN.value})) "
            "OR (organization_id IS NULL AND department_id IS NULL)",
            name="platform_roles_no_org_dept",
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
        Index(None, "role_id"),
        Index(None, "organization_id"),
        Index(None, "department_id"),
        Index(None, "created_by"),
        Index(None, "is_active", "deleted_at"),
    )

    role: Mapped[Role] = relationship("Role", back_populates="users", lazy="select")
    organization: Mapped[Organization | None] = relationship(
        "Organization",
        foreign_keys=[organization_id],
        back_populates="users",
        overlaps="department",
        lazy="select",
    )
    department: Mapped[Department | None] = relationship(
        "Department",
        foreign_keys=[organization_id, department_id],
        back_populates="users",
        overlaps="organization,users",
        lazy="select",
    )
