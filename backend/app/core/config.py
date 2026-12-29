import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values, load_dotenv


BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE_PATH = BACKEND_DIR / ".env"
load_dotenv(ENV_FILE_PATH)


def _read_env_mtime(env_path: Path) -> int | None:
    try:
        return env_path.stat().st_mtime_ns
    except OSError:
        return None


_env_file_mtime_ns = _read_env_mtime(ENV_FILE_PATH)


def _apply_email_settings(values: dict[str, str | None] | None = None) -> None:
    global SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM
    global FRONTEND_URL, INVITE_EXPIRE_HOURS, PASSWORD_RESET_EXPIRE_HOURS, EMAIL_BACKEND

    def _get(key: str, default: str = "") -> str:
        if values is not None:
            raw = values.get(key)
            return str(raw) if raw is not None else default
        return os.getenv(key, default)

    SMTP_HOST = _get("SMTP_HOST", "").strip()
    SMTP_PORT = int((_get("SMTP_PORT", "587") or "587").strip())
    SMTP_USER = _get("SMTP_USER", "").strip()
    SMTP_PASSWORD = _get("SMTP_PASSWORD", "").strip()
    SMTP_FROM = _get("SMTP_FROM", "").strip() or SMTP_USER or "no-reply@knowbase.local"
    FRONTEND_URL = (_get("FRONTEND_URL", "http://localhost:5173").strip() or "http://localhost:5173").rstrip("/")
    INVITE_EXPIRE_HOURS = int((_get("INVITE_EXPIRE_HOURS", "48") or "48").strip())
    PASSWORD_RESET_EXPIRE_HOURS = int((_get("PASSWORD_RESET_EXPIRE_HOURS", "1") or "1").strip())
    default_backend = "smtp" if SMTP_HOST else "console"
    EMAIL_BACKEND = (_get("EMAIL_BACKEND", default_backend) or default_backend).strip().lower()


def refresh_email_settings(*, env_path: Path | None = None, force: bool = False) -> bool:
    """Reload email-related settings if the .env file changed on disk."""
    global _env_file_mtime_ns
    target_path = env_path or ENV_FILE_PATH
    current_mtime = _read_env_mtime(target_path)
    if not force and current_mtime == _env_file_mtime_ns:
        return False

    _env_file_mtime_ns = current_mtime
    if current_mtime is None:
        return False

    parsed = dotenv_values(target_path)
    _apply_email_settings(parsed)
    return True


JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "15"))
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "30"))
if min(ACCESS_TOKEN_EXPIRE_MINUTES, REFRESH_TOKEN_EXPIRE_DAYS) <= 0:
    raise RuntimeError("Authentication lifetimes must be positive")
REDIS_URL = os.getenv("REDIS_URL", "")
LOGIN_RATE_LIMIT_ATTEMPTS = int(os.getenv("LOGIN_RATE_LIMIT_ATTEMPTS", "5"))
LOGIN_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("LOGIN_RATE_LIMIT_WINDOW_SECONDS", "60"))

SMTP_HOST = ""
SMTP_PORT = 587
SMTP_USER = ""
SMTP_PASSWORD = ""
SMTP_FROM = "no-reply@knowbase.local"
FRONTEND_URL = "http://localhost:5173"
INVITE_EXPIRE_HOURS = 48
PASSWORD_RESET_EXPIRE_HOURS = 1
EMAIL_BACKEND = "console"
_apply_email_settings()

# Keep the trusted browser origin independent of email settings hot reloads.
AUTH_ORIGIN = FRONTEND_URL
_origin = urlsplit(AUTH_ORIGIN)
if not _origin.hostname or _origin.path or _origin.query or _origin.fragment or _origin.username:
    raise RuntimeError("FRONTEND_URL must be an explicit origin")
COOKIE_SECURE = _origin.scheme == "https"
if not COOKIE_SECURE and not (
    _origin.scheme == "http" and _origin.hostname in {"localhost", "127.0.0.1", "::1"}
):
    raise RuntimeError("FRONTEND_URL must use HTTPS outside local development")

FORGOT_PASSWORD_RATE_LIMIT_ATTEMPTS = int(os.getenv("FORGOT_PASSWORD_RATE_LIMIT_ATTEMPTS", "3"))
FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS", "3600"))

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
