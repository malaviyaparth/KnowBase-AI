from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.deps import get_current_token_payload, get_current_user
from app.core.security import create_access_token
from app.database.session import get_db
from app.models.auth_session import AuthSession
from app.models.membership import Membership
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LoginResponse,
    MembershipSummary,
    RefreshResponse,
    ResetPasswordRequest,
    SelectCompanyRequest,
    SelectCompanyResponse,
)
from app.schemas.user import ProfileUpdateRequest, UserResponse
from app.services import session_service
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


cookie_guard = [Depends(session_service.check_origin)]


@router.post("/login", response_model=LoginResponse, dependencies=cookie_guard)
def login_endpoint(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    user, memberships, org = login(db, payload.identifier, payload.password, request)
    session = session_service.start_session(db, user, org, response)
    token, expires_in = create_access_token(user, org, session_id=session.id)
    return LoginResponse(
        access_token=token,
        expires_in=expires_in,
        user=_user_shape(user),
        memberships=[_membership_shape(m) for m in memberships],
    )


@router.post("/refresh", response_model=RefreshResponse, dependencies=cookie_guard)
def refresh_endpoint(request: Request, response: Response, db: Session = Depends(get_db)):
    session, user, memberships = session_service.refresh_session(db, request, response)
    token, expires_in = create_access_token(user, session.organization_id, session_id=session.id)
    return RefreshResponse(
        access_token=token, expires_in=expires_in, user=_user_shape(user),
        memberships=[_membership_shape(m) for m in memberships],
        selected_organization_id=session.organization_id,
    )


@router.post("/logout", dependencies=cookie_guard)
def logout_endpoint(request: Request, response: Response, db: Session = Depends(get_db)):
    session_service.logout(db, request, response)
    return {"detail": "Signed out"}


@router.post("/logout-all", dependencies=cookie_guard)
def logout_all_endpoint(
    response: Response, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    session_service.logout_all(db, current_user)
    session_service.clear_cookie(response)
    return {"detail": "Signed out of all sessions"}


@router.post("/select-company", response_model=SelectCompanyResponse)
def select_company_endpoint(
    payload: SelectCompanyRequest,
    response: Response,
    claims: dict = Depends(get_current_token_payload),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = select_company(db, current_user, payload.organization_id)
    sid = UUID(claims["sid"]) if "sid" in claims else None
    if sid:
        session = db.get(AuthSession, sid)
        session.organization_id = membership.organization_id
        db.commit()
    response.headers["Cache-Control"] = "no-store"
    token, expires_in = create_access_token(current_user, membership.organization_id, session_id=sid)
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
