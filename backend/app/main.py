
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.redis import connect_redis, close_redis


# Redis lifecycle management
@asynccontextmanager
async def lifespan(application: FastAPI):

    # Connect Redis when application starts
    await connect_redis()

    yield

    # Disconnect Redis when application stops
    await close_redis()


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
