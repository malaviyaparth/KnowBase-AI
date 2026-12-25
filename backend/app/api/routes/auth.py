from fastapi import APIRouter, BackgroundTasks, Depends, Request
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.membership import Membership
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LoginResponse,
    MembershipSummary,
    ResetPasswordRequest,
    SelectCompanyRequest,
    SelectCompanyResponse,
)
from app.schemas.user import ProfileUpdateRequest, UserResponse
from app.services.auth_service import (
    change_password,
    forgot_password,
    login,
    reset_password,
    select_company,
    update_profile,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _user_shape(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name if user.role else None,
    )


def _membership_shape(membership: Membership) -> MembershipSummary:
    return MembershipSummary(
        organization_id=membership.organization_id,
        name=membership.organization.name,
        role=membership.role.name,
        department_id=membership.department_id,
    )


@router.post("/login", response_model=LoginResponse)
def login_endpoint(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    token, expires_in, user, memberships = login(db, payload.identifier, payload.password, request)
    return LoginResponse(
        access_token=token,
        expires_in=expires_in,
        user=_user_shape(user),
        memberships=[_membership_shape(m) for m in memberships],
    )


@router.post("/select-company", response_model=SelectCompanyResponse)
def select_company_endpoint(
    payload: SelectCompanyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    token, expires_in, membership = select_company(db, current_user, payload.organization_id)
    return SelectCompanyResponse(
        access_token=token,
        expires_in=expires_in,
        membership=_membership_shape(membership),
    )


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)):
    return _user_shape(current_user)


@router.patch("/me", response_model=UserResponse)
def update_me(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _user_shape(update_profile(db, current_user, payload.full_name))


@router.post("/change-password")
def change_password_endpoint(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    change_password(db, current_user, payload.current_password, payload.new_password)
    return {"detail": "Password changed successfully"}


@router.post("/forgot-password")
def forgot_password_endpoint(
    payload: ForgotPasswordRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    detail = forgot_password(db, str(payload.email), request, background_tasks)
    return {"detail": detail}


@router.post("/reset-password")
def reset_password_endpoint(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    reset_password(db, payload.token, payload.new_password)
    return {"detail": "Password reset successfully"}
