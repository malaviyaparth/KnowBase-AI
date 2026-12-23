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
    UniqueConstraint,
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
    from app.models.user import User


class Membership(Base):
    """Organization-scoped user membership and company role assignment."""

    __tablename__ = "memberships"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="RESTRICT"),
        nullable=False,
    )
    role_id: Mapped[int] = mapped_column(
        SmallInteger,
        ForeignKey("roles.id", ondelete="RESTRICT"),
        nullable=False,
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

    __table_args__ = (
        UniqueConstraint("user_id", "organization_id"),
        Index(
            "uq_memberships_single_company_owner",
            "organization_id",
            unique=True,
            postgresql_where=text(f"role_id = {RoleEnum.COMPANY_OWNER.value}"),
        ),
        ForeignKeyConstraint(
            ["organization_id", "department_id"],
            ["departments.organization_id", "departments.id"],
            ondelete="RESTRICT",
            match="SIMPLE",
        ),
        CheckConstraint(
            f"role_id IN ({RoleEnum.COMPANY_OWNER.value}, {RoleEnum.MANAGER.value}, "
            f"{RoleEnum.HR.value}, {RoleEnum.EMPLOYEE.value})",
            name="company_role_only",
        ),
        CheckConstraint(
            f"role_id <> {RoleEnum.EMPLOYEE.value} OR department_id IS NOT NULL",
            name="employee_requires_department",
        ),
        Index(None, "user_id"),
        Index(None, "organization_id"),
        Index(None, "role_id"),
        Index(None, "department_id"),
        Index(None, "created_by"),
        Index(None, "is_active", "deleted_at"),
    )

    user: Mapped[User] = relationship(
        "User",
        foreign_keys=[user_id],
        back_populates="memberships",
        lazy="select",
    )
    organization: Mapped[Organization] = relationship(
        "Organization",
        foreign_keys=[organization_id],
        back_populates="memberships",
        overlaps="department",
        lazy="select",
    )
    role: Mapped[Role] = relationship("Role", back_populates="memberships", lazy="select")
    department: Mapped[Department | None] = relationship(
        "Department",
        foreign_keys=[organization_id, department_id],
        back_populates="memberships",
        overlaps="organization,memberships",
        lazy="select",
    )
