import logging
import secrets
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

import redis
from fastapi import BackgroundTasks, HTTPException, Request, UploadFile, status
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from app.core import config
from app.core.constants import ActionTokenPurpose, RegistrationStatus, RoleEnum
from app.models.company_registration_request import CompanyRegistrationRequest
from app.models.registration_document import RegistrationDocument
from app.models.user import User
from app.repositories.company_request_repository import CompanyRequestRepository
from app.services import token_service
from app.services.email_service import enqueue_activation_email, enqueue_rejection_email

logger = logging.getLogger(__name__)

MIN_DOCUMENTS = 1
MAX_DOCUMENTS = 5
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
_CHUNK_SIZE = 64 * 1024
_PDF_SIGNATURE = b"%PDF-"
_EMAIL_ADAPTER = TypeAdapter(EmailStr)

repo = CompanyRequestRepository()


def _redis_client():
    if not config.REDIS_URL:
        return None
    try:
        client = redis.Redis.from_url(
            config.REDIS_URL,
            decode_responses=True,
            socket_connect_timeout=1,
            socket_timeout=1,
        )
        client.ping()
        return client
    except Exception as exc:
        logger.warning("Redis unavailable for company request rate limiting: %s", exc.__class__.__name__)
        return None


def _rate_limit_key(client_ip: str) -> str:
    return f"company_request:{client_ip}"


def _enforce_rate_limit(request: Request) -> None:
    client = _redis_client()
    if client is None:
        return

    client_ip = request.client.host if request.client else "unknown"
    key = _rate_limit_key(client_ip)
    limit = config.COMPANY_REQUEST_RATE_LIMIT_ATTEMPTS
    window = config.COMPANY_REQUEST_RATE_LIMIT_WINDOW_SECONDS

    try:
        current = client.get(key)
        if current and int(current) >= limit:
            ttl = client.ttl(key)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many company registration requests",
                headers={"Retry-After": str(ttl if ttl and ttl > 0 else window)},
            )
        count = client.incr(key)
        if count == 1:
            client.expire(key, window)
        if count > limit:
            ttl = client.ttl(key)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many company registration requests",
                headers={"Retry-After": str(ttl if ttl and ttl > 0 else window)},
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Redis unavailable while checking company request rate limit: %s", exc.__class__.__name__)


def _validate_text_fields(
    owner_name: str,
    email: str,
    phone: str,
    company_name: str,
) -> tuple[str, str, str, str]:
    clean_owner = owner_name.strip()
    if not clean_owner or len(clean_owner) > 255:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Owner name must be between 1 and 255 characters",
        )

    clean_company = company_name.strip()
    if not clean_company or len(clean_company) > 255:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Company name must be between 1 and 255 characters",
        )

    clean_phone = phone.strip()
    if not clean_phone or len(clean_phone) > 50:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Phone must be between 1 and 50 characters",
        )

    try:
        validated_email = _EMAIL_ADAPTER.validate_python(email.strip())
    except ValidationError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid email address",
        )

    return clean_owner, str(validated_email).lower(), clean_phone, clean_company


def _read_and_validate_pdfs(documents: list[UploadFile]) -> list[tuple[str, bytes]]:
    if not documents or len(documents) < MIN_DOCUMENTS or len(documents) > MAX_DOCUMENTS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Upload between 1 and 5 PDF documents",
        )

    validated: list[tuple[str, bytes]] = []
    for upload in documents:
        safe_name = Path(upload.filename or "").name.strip()
        if not safe_name or Path(safe_name).suffix.lower() != ".pdf":
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Only PDF files (.pdf) are allowed",
            )

        chunks: list[bytes] = []
        total_size = 0
        upload.file.seek(0)
        while True:
            chunk = upload.file.read(_CHUNK_SIZE)
            if not chunk:
                break
            total_size += len(chunk)
            if total_size > MAX_FILE_SIZE_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="Each PDF file must not exceed 10 MB",
                )
            chunks.append(chunk)

        content = b"".join(chunks)
        if len(content) < len(_PDF_SIGNATURE) or not content.startswith(_PDF_SIGNATURE):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Invalid PDF file signature",
            )

        validated.append((safe_name[:255], content))

    return validated


def _cleanup_files(written_files: list[Path], request_dir: Path | None) -> None:
    for file_path in written_files:
        try:
            file_path.unlink(missing_ok=True)
        except OSError:
            logger.warning("Failed to clean up uploaded file %s", file_path.name)
    if request_dir is not None:
        try:
            request_dir.rmdir()
        except OSError:
            pass


def submit_company_request(
    db: Session,
    *,
    request: Request,
    owner_name: str,
    email: str,
    phone: str,
    company_name: str,
    documents: list[UploadFile],
) -> CompanyRegistrationRequest:
    _enforce_rate_limit(request)

    clean_owner, clean_email, clean_phone, clean_company = _validate_text_fields(
        owner_name,
        email,
        phone,
        company_name,
    )

    if repo.is_company_name_registered(db, clean_company):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A company with this name is already registered",
        )
    if repo.has_open_request_for_company(db, clean_company):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An open registration request already exists for this company",
        )
    if repo.is_platform_account_email(db, clean_email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email belongs to a platform account",
        )

    validated_pdfs = _read_and_validate_pdfs(documents)

    written_files: list[Path] = []
    request_dir: Path | None = None
    try:
        reg_request = repo.create_request(
            db,
            company_name=clean_company,
            owner_name=clean_owner,
            email=clean_email,
            phone=clean_phone,
            status=RegistrationStatus.PENDING.value,
        )

        upload_root = Path(config.REGISTRATION_UPLOAD_DIR).resolve()
        request_dir = (upload_root / str(reg_request.id)).resolve()
        if not request_dir.is_relative_to(upload_root):
            raise RuntimeError("Invalid registration storage path")
        request_dir.mkdir(parents=True, exist_ok=True)

        for original_name, content in validated_pdfs:
            stored_filename = f"{secrets.token_hex(16)}.pdf"
            target_path = (request_dir / stored_filename).resolve()
            if not target_path.is_relative_to(request_dir):
                raise RuntimeError("Invalid registration document path")
            target_path.write_bytes(content)
            written_files.append(target_path)

            repo.create_document(
                db,
                request_id=reg_request.id,
                original_name=original_name,
                stored_path=f"{reg_request.id}/{stored_filename}",
                size_bytes=len(content),
            )

        db.commit()
        db.refresh(reg_request)
        return reg_request
    except HTTPException:
        db.rollback()
        _cleanup_files(written_files, request_dir)
        raise
    except Exception:
        db.rollback()
        _cleanup_files(written_files, request_dir)
        raise


def list_company_requests(
    db: Session,
    *,
    status_filter: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CompanyRegistrationRequest], int]:
    return repo.list_requests(
        db,
        status_filter=status_filter,
        search=search,
        page=page,
        page_size=page_size,
    )


def get_company_request(db: Session, request_id: UUID) -> CompanyRegistrationRequest:
    reg_request = repo.get_by_id(db, request_id)
    if reg_request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Company registration request not found",
        )
    return reg_request


def get_company_request_document_file(
    db: Session,
    request_id: UUID,
    doc_id: UUID,
) -> tuple[RegistrationDocument, Path]:
    doc = repo.get_document(db, request_id, doc_id)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registration document not found",
        )

    upload_root = Path(config.REGISTRATION_UPLOAD_DIR).resolve()
    file_path = (upload_root / doc.stored_path).resolve()
    if not file_path.is_relative_to(upload_root) or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registration document file not found",
        )

    return doc, file_path


def approve_company_request(
    db: Session,
    *,
    request_id: UUID,
    reviewer: User,
    background_tasks: BackgroundTasks,
) -> CompanyRegistrationRequest:
    reg_request = repo.get_by_id(db, request_id, for_update=True)
    if reg_request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Company registration request not found",
        )
    if reg_request.status != RegistrationStatus.PENDING.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot approve request with status '{reg_request.status}'",
        )
    if repo.is_company_name_registered(db, reg_request.company_name):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A company with this name is already registered",
        )
    if repo.is_platform_account_email(db, reg_request.email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email belongs to a platform account",
        )

    reg_request.status = RegistrationStatus.APPROVED.value
    reg_request.reviewed_by = reviewer.id
    reg_request.reviewed_at = datetime.now(timezone.utc)

    token, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.OWNER_ACTIVATION,
        email=reg_request.email,
        full_name=reg_request.owner_name,
        role_id=RoleEnum.COMPANY_OWNER.value,
        registration_request_id=reg_request.id,
        invited_by=reviewer.id,
    )
    db.commit()
    db.refresh(reg_request)

    enqueue_activation_email(
        background_tasks,
        to_email=token.email,
        purpose=ActionTokenPurpose.OWNER_ACTIVATION,
        raw_token=raw_token,
        full_name=reg_request.owner_name,
        company_name=reg_request.company_name,
        role_name="CompanyOwner",
    )
    return reg_request


def reject_company_request(
    db: Session,
    *,
    request_id: UUID,
    reason: str,
    reviewer: User,
    background_tasks: BackgroundTasks,
) -> CompanyRegistrationRequest:
    clean_reason = reason.strip()
    if not clean_reason:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Rejection reason is required",
        )

    reg_request = repo.get_by_id(db, request_id, for_update=True)
    if reg_request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Company registration request not found",
        )
    if reg_request.status != RegistrationStatus.PENDING.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot reject request with status '{reg_request.status}'",
        )

    stored_paths = [doc.stored_path for doc in reg_request.documents]

    reg_request.status = RegistrationStatus.REJECTED.value
    reg_request.rejection_reason = clean_reason
    reg_request.reviewed_by = reviewer.id
    reg_request.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(reg_request)

    upload_root = Path(config.REGISTRATION_UPLOAD_DIR).resolve()
    files_to_remove: list[Path] = []
    for rel_path in stored_paths:
        resolved = (upload_root / rel_path).resolve()
        if resolved.is_relative_to(upload_root):
            files_to_remove.append(resolved)
    _cleanup_files(files_to_remove, (upload_root / str(reg_request.id)).resolve())

    enqueue_rejection_email(
        background_tasks,
        to_email=reg_request.email,
        owner_name=reg_request.owner_name,
        company_name=reg_request.company_name,
        reason=clean_reason,
    )
    return reg_request


def resend_company_request_activation(
    db: Session,
    *,
    request_id: UUID,
    reviewer: User,
    background_tasks: BackgroundTasks,
) -> CompanyRegistrationRequest:
    reg_request = repo.get_by_id(db, request_id, for_update=True)
    if reg_request is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Company registration request not found",
        )
    if reg_request.status != RegistrationStatus.APPROVED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Activation can only be resent for approved requests",
        )
    if repo.is_platform_account_email(db, reg_request.email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email belongs to a platform account",
        )

    token, raw_token = token_service.create_token(
        db,
        purpose=ActionTokenPurpose.OWNER_ACTIVATION,
        email=reg_request.email,
        full_name=reg_request.owner_name,
        role_id=RoleEnum.COMPANY_OWNER.value,
        registration_request_id=reg_request.id,
        invited_by=reviewer.id,
        commit=True,
    )
    enqueue_activation_email(
        background_tasks,
        to_email=token.email,
        purpose=ActionTokenPurpose.OWNER_ACTIVATION,
        raw_token=raw_token,
        full_name=reg_request.owner_name,
        company_name=reg_request.company_name,
        role_name="CompanyOwner",
    )
    return reg_request
