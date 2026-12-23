import os
from pathlib import Path

from dotenv import load_dotenv


BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")


JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
REDIS_URL = os.getenv("REDIS_URL", "")
LOGIN_RATE_LIMIT_ATTEMPTS = int(os.getenv("LOGIN_RATE_LIMIT_ATTEMPTS", "5"))
LOGIN_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("LOGIN_RATE_LIMIT_WINDOW_SECONDS", "60"))

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "") or SMTP_USER or "no-reply@knowbase.local"
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
INVITE_EXPIRE_HOURS = int(os.getenv("INVITE_EXPIRE_HOURS", "48"))
PASSWORD_RESET_EXPIRE_HOURS = int(os.getenv("PASSWORD_RESET_EXPIRE_HOURS", "1"))
FORGOT_PASSWORD_RATE_LIMIT_ATTEMPTS = int(os.getenv("FORGOT_PASSWORD_RATE_LIMIT_ATTEMPTS", "3"))
FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS", "3600"))
EMAIL_BACKEND = os.getenv("EMAIL_BACKEND", "smtp" if SMTP_HOST else "console").strip().lower()

_raw_upload_dir = os.getenv("REGISTRATION_UPLOAD_DIR", "").strip()
REGISTRATION_UPLOAD_DIR = (
    (Path(_raw_upload_dir) if Path(_raw_upload_dir).is_absolute() else (BACKEND_DIR / _raw_upload_dir))
    if _raw_upload_dir
    else (BACKEND_DIR / "storage" / "registrations")
)
COMPANY_REQUEST_RATE_LIMIT_ATTEMPTS = int(os.getenv("COMPANY_REQUEST_RATE_LIMIT_ATTEMPTS", "3"))
COMPANY_REQUEST_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("COMPANY_REQUEST_RATE_LIMIT_WINDOW_SECONDS", "3600"))


if not JWT_SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY is not configured in backend/.env")
