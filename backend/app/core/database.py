import os
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError


BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")


def _normalize_postgres_url(driver: str) -> str:
    database_url = os.getenv("DATABASE_URL")

    if not database_url:
        raise RuntimeError("DATABASE_URL is not configured in backend/.env")

    for prefix in (
        "postgres://",
        "postgresql://",
        "postgresql+asyncpg://",
        "postgresql+psycopg://",
    ):
        if database_url.startswith(prefix):
            return database_url.replace(prefix, f"postgresql+{driver}://", 1)

    raise RuntimeError("DATABASE_URL must use a PostgreSQL connection scheme")


def _strip_sslmode(database_url: str) -> str:
    parts = urlsplit(database_url)
    query = [(key, value) for key, value in parse_qsl(parts.query) if key.lower() != "sslmode"]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def get_database_url() -> str:
    return _strip_sslmode(_normalize_postgres_url("asyncpg"))


def get_sync_database_url() -> str:
    return _strip_sslmode(_normalize_postgres_url("psycopg"))


DATABASE_URL = get_database_url()

engine: AsyncEngine = create_async_engine(
    DATABASE_URL,
    connect_args={"ssl": "require"},
    pool_pre_ping=True,
    pool_recycle=1800,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def connect_database() -> None:
    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
        print("Database connected successfully!")
    except SQLAlchemyError as exc:
        await engine.dispose()
        raise RuntimeError("Unable to connect to the Supabase PostgreSQL database") from exc


async def close_database() -> None:
    await engine.dispose()


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
        except SQLAlchemyError:
            await session.rollback()
            raise
        finally:
            await session.close()
