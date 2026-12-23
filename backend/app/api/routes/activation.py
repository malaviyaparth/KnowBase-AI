from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.schemas.activation import (
    ActivationCompleteRequest,
    ActivationCompleteResponse,
    ActivationValidateRequest,
    ActivationValidateResponse,
)
from app.services.activation_service import complete_activation, validate_activation

router = APIRouter(prefix="/api/activation", tags=["Activation"])


@router.post("/validate", response_model=ActivationValidateResponse)
def validate_activation_endpoint(
    payload: ActivationValidateRequest,
    db: Session = Depends(get_db),
):
    return validate_activation(db, payload.token)


@router.post("/complete", response_model=ActivationCompleteResponse)
def complete_activation_endpoint(
    payload: ActivationCompleteRequest,
    db: Session = Depends(get_db),
):
    return complete_activation(db, payload)
