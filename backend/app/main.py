from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.database import close_database, connect_database
from app.core.redis import close_redis, connect_redis
from app.api.routes.activation import router as activation_router
from app.api.routes.admin_organizations import router as admin_organizations_router
from app.api.routes.auth import router as auth_router
from app.api.routes.company_requests import (
    admin_router as company_requests_admin_router,
    public_router as company_requests_public_router,
)
from app.api.routes.departments import router as departments_router
from app.api.routes.members import router as members_router
from app.api.routes.superadmin_admins import router as superadmin_admins_router


# Redis and PostgreSQL lifecycle management
@asynccontextmanager
async def lifespan(application: FastAPI):

    # Connect PostgreSQL first, then keep Redis lifecycle independent
    await connect_database()

    try:
        await connect_redis()
    except Exception:
        await close_database()
        raise

    try:
        yield
    finally:
        try:
            await close_redis()
        finally:
            await close_database()


# FastAPI application
application = FastAPI(
    lifespan=lifespan
)


# CORS configuration
application.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Existing API
@application.get("/dev/{id}")
def get_dev(id: int):
    return {
        "id": id,
        "name": "Parth",
        "branch": "Computer Engineering"
    }

# Include the authentication, activation, company requests, and SuperAdmin routers
application.include_router(auth_router)
application.include_router(activation_router)
application.include_router(company_requests_public_router)
application.include_router(company_requests_admin_router)
application.include_router(admin_organizations_router)
application.include_router(departments_router)
application.include_router(members_router)
application.include_router(superadmin_admins_router)
