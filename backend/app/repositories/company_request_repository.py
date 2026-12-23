from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.constants import PLATFORM_ROLE_IDS, RegistrationStatus
from app.models.company_registration_request import CompanyRegistrationRequest
from app.models.organization import Organization
from app.models.registration_document import RegistrationDocument
from app.models.user import User


class CompanyRequestRepository:
    """Queries for company registration requests and supporting documents."""

    def is_company_name_registered(self, db: Session, company_name: str) -> bool:
        return (
            db.scalar(
                select(Organization.id)
                .where(func.lower(Organization.name) == company_name.lower())
                .limit(1)
            )
            is not None
        )

    def has_open_request_for_company(self, db: Session, company_name: str) -> bool:
        return (
            db.scalar(
                select(CompanyRegistrationRequest.id)
                .where(
                    func.lower(CompanyRegistrationRequest.company_name) == company_name.lower(),
                    CompanyRegistrationRequest.status.in_(
                        (RegistrationStatus.PENDING.value, RegistrationStatus.APPROVED.value)
                    ),
                )
                .limit(1)
            )
            is not None
        )

    def is_platform_account_email(self, db: Session, email: str) -> bool:
        return (
            db.scalar(
                select(User.id)
                .where(
                    func.lower(User.email) == email.lower(),
                    User.role_id.in_(PLATFORM_ROLE_IDS),
                )
                .limit(1)
            )
            is not None
        )

    def create_request(self, db: Session, **values) -> CompanyRegistrationRequest:
        req = CompanyRegistrationRequest(**values)
        db.add(req)
        db.flush()
        return req

    def create_document(self, db: Session, **values) -> RegistrationDocument:
        doc = RegistrationDocument(**values)
        db.add(doc)
        db.flush()
        return doc

    def list_requests(
        self,
        db: Session,
        *,
        status_filter: str | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[CompanyRegistrationRequest], int]:
        stmt = select(CompanyRegistrationRequest).options(
            selectinload(CompanyRegistrationRequest.documents)
        )
        if status_filter:
            stmt = stmt.where(CompanyRegistrationRequest.status == status_filter)
        if search:
            term = f"%{search.strip().lower()}%"
            stmt = stmt.where(
                or_(
                    func.lower(CompanyRegistrationRequest.company_name).like(term),
                    func.lower(CompanyRegistrationRequest.owner_name).like(term),
                    func.lower(CompanyRegistrationRequest.email).like(term),
                )
            )

        total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        items = db.scalars(
            stmt.order_by(CompanyRegistrationRequest.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return list(items), total

    def get_by_id(
        self,
        db: Session,
        request_id: UUID,
        *,
        for_update: bool = False,
    ) -> CompanyRegistrationRequest | None:
        stmt = (
            select(CompanyRegistrationRequest)
            .options(selectinload(CompanyRegistrationRequest.documents))
            .where(CompanyRegistrationRequest.id == request_id)
        )
        if for_update:
            stmt = stmt.with_for_update()
        return db.scalar(stmt)

    def get_document(
        self,
        db: Session,
        request_id: UUID,
        doc_id: UUID,
    ) -> RegistrationDocument | None:
        stmt = select(RegistrationDocument).where(
            RegistrationDocument.id == doc_id,
            RegistrationDocument.request_id == request_id,
        )
        return db.scalar(stmt)
