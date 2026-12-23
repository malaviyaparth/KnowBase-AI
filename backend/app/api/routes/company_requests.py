from typing import Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.deps import require_platform_roles
from app.database.session import get_db
from app.models.user import User
from app.schemas.company_request import (
    CompanyRequestItem,
    CompanyRequestListResponse,
    CompanyRequestReject,
)
from app.services.company_request_service import (
    approve_company_request,
    get_company_request,
    get_company_request_document_file,
    list_company_requests,
    reject_company_request,
    resend_company_request_activation,
    submit_company_request,
)

public_router = APIRouter(prefix="/api/company-requests", tags=["Company Registration Requests"])
admin_router = APIRouter(
    prefix="/api/admin/company-requests",
    tags=["Admin - Company Registration Requests"],
)
admin_or_superadmin = require_platform_roles("SuperAdmin", "Admin")


@public_router.post("", response_model=CompanyRequestItem, status_code=201)
def submit_company_request_endpoint(
    request: Request,
    owner_name: str = Form(...),
    email: str = Form(...),
    phone: str = Form(...),
    company_name: str = Form(...),
    documents: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    return submit_company_request(
        db,
        request=request,
        owner_name=owner_name,
        email=email,
        phone=phone,
        company_name=company_name,
        documents=documents,
    )


@admin_router.get("", response_model=CompanyRequestListResponse)
def list_company_requests_endpoint(
    status: Literal["pending", "approved", "activated", "rejected"] | None = None,
    search: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    items, total = list_company_requests(
        db,
        status_filter=status,
        search=search,
        page=page,
        page_size=page_size,
    )
    return CompanyRequestListResponse(
        items=[CompanyRequestItem.model_validate(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@admin_router.get("/{id}", response_model=CompanyRequestItem)
def get_company_request_endpoint(
    id: UUID,
    _: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    return CompanyRequestItem.model_validate(get_company_request(db, id))


@admin_router.get("/{id}/documents/{doc_id}")
def download_company_request_document_endpoint(
    id: UUID,
    doc_id: UUID,
    _: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    doc, file_path = get_company_request_document_file(db, id, doc_id)
    return FileResponse(
        path=str(file_path),
        media_type="application/pdf",
        filename=doc.original_name,
    )


@admin_router.post("/{id}/approve", response_model=CompanyRequestItem)
def approve_company_request_endpoint(
    id: UUID,
    background_tasks: BackgroundTasks,
    reviewer: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    return CompanyRequestItem.model_validate(
        approve_company_request(db, request_id=id, reviewer=reviewer, background_tasks=background_tasks)
    )


@admin_router.post("/{id}/reject", response_model=CompanyRequestItem)
def reject_company_request_endpoint(
    id: UUID,
    payload: CompanyRequestReject,
    background_tasks: BackgroundTasks,
    reviewer: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    return CompanyRequestItem.model_validate(
        reject_company_request(
            db,
            request_id=id,
            reason=payload.reason,
            reviewer=reviewer,
            background_tasks=background_tasks,
        )
    )


@admin_router.post("/{id}/resend-activation", response_model=CompanyRequestItem)
def resend_company_request_activation_endpoint(
    id: UUID,
    background_tasks: BackgroundTasks,
    reviewer: User = Depends(admin_or_superadmin),
    db: Session = Depends(get_db),
):
    return CompanyRequestItem.model_validate(
        resend_company_request_activation(
            db,
            request_id=id,
            reviewer=reviewer,
            background_tasks=background_tasks,
        )
    )
