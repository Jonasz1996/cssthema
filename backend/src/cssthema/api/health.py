"""Liveness en readiness (buiten /api/v1, zie docs/05 § 4.11)."""

import asyncio
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel
from sqlalchemy import text

from cssthema import __version__

router = APIRouter(tags=["health"])

# Een afhankelijkheid die de verbinding aanneemt maar niet antwoordt, telt als "error".
PROBE_TIMEOUT_S = 2.0
ENCODING_QUERY = (
    "SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database()"
)


class HealthStatus(BaseModel):
    status: Literal["ok", "unavailable"]
    checks: dict[str, Literal["ok", "error"]] = {}
    version: str = __version__


@router.get("/healthz", response_model=HealthStatus, operation_id="health_live")
async def healthz() -> HealthStatus:
    return HealthStatus(status="ok")


@router.get(
    "/readyz",
    response_model=HealthStatus,
    responses={503: {"model": HealthStatus}},
    operation_id="health_ready",
)
async def readyz(request: Request, response: Response) -> HealthStatus:
    checks: dict[str, Literal["ok", "error"]] = {}
    try:
        async with asyncio.timeout(PROBE_TIMEOUT_S):
            async with request.app.state.engine.connect() as conn:
                encoding = await conn.scalar(text(ENCODING_QUERY))
        checks["database"] = "ok"
        # Een database in SQL_ASCII geeft een fout 500 bij elke é of ë (deploy/debian).
        checks["database_encoding"] = "ok" if encoding == "UTF8" else "error"
    except Exception:  # inclusief TimeoutError
        checks["database"] = "error"
    try:
        async with asyncio.timeout(PROBE_TIMEOUT_S):
            await request.app.state.redis.ping()
        checks["redis"] = "ok"
    except Exception:
        checks["redis"] = "error"

    ok = all(v == "ok" for v in checks.values())
    if not ok:
        response.status_code = 503
    return HealthStatus(status="ok" if ok else "unavailable", checks=checks)
