from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, String, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.models.company_registration_request import CompanyRegistrationRequest


class RegistrationDocument(Base):
    """Supporting document uploaded with a company registration request."""

    __tablename__ = "registration_documents"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "company_registration_requests.id",
            ondelete="RESTRICT",
            name="fk_reg_documents_request_id_company_reg_requests",
        ),
        nullable=False,
    )
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(512), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    __table_args__ = (
        CheckConstraint("size_bytes >= 0", name="non_negative_size"),
        Index(None, "request_id"),
    )

    request: Mapped[CompanyRegistrationRequest] = relationship(
        "CompanyRegistrationRequest",
        back_populates="documents",
        lazy="select",
    )
