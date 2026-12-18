from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.schemas.auth import ChangePasswordRequest, LoginRequest, LoginResponse
from app.schemas.user import UserResponse
from app.services.auth_service import change_password, login


router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _user_shape(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name,
        organization_id=user.organization_id,
        department_id=user.department_id,
    )


@router.post("/login", response_model=LoginResponse)
def login_endpoint(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    token, expires_in, user = login(db, payload.identifier, payload.password, request)
    return LoginResponse(access_token=token, expires_in=expires_in, user=_user_shape(user))


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)):
    return _user_shape(current_user)


@router.post("/change-password")
def change_password_endpoint(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    change_password(db, current_user, payload.current_password, payload.new_password)
    return {"detail": "Password changed successfully"}
