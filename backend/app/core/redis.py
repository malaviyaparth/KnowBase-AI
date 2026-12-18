import os
from pathlib import Path

import redis.asyncio as redis
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env")

redis_client = None


async def connect_redis():
    global redis_client

    redis_url = os.getenv("REDIS_URL")

    if not redis_url or not redis_url.startswith(("redis://", "rediss://")):
        raise ValueError(
            "Invalid REDIS_URL. Expected a redis:// or rediss:// URL"
        )

    redis_client = redis.from_url(
        redis_url,
        decode_responses=True,
        socket_connect_timeout=10,
        socket_timeout=10,
    )

    try:
        await redis_client.ping()
        print("Redis connected successfully!")

    except Exception:
        await redis_client.aclose()
        redis_client = None
        raise


async def close_redis():
    global redis_client

    if redis_client:
        await redis_client.aclose()
        redis_client = None


def get_redis():
    if redis_client is None:
        raise RuntimeError("Redis is not connected")

    return redis_client
