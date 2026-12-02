"""/api/health: whether the app can reach its database and deck-agent.

No auth and no CSRF; the body is booleans only, so it leaks nothing. Compose's
web healthcheck calls it. The session origin never serves it (SessionOriginGuard).
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

router = APIRouter()

TIMEOUT = 2.0   # seconds, for each check


def _db_ok(request: Request) -> bool:
    with request.app.state.sessionmaker() as session:
        session.execute(text("SELECT 1"))
    return True


def _agent_ok(request: Request) -> bool:
    """deck-agent's ping verb: no session, and it writes no audit line."""
    return bool(request.app.state.agent.ping())


def _check(fn: Any, request: Request) -> bool:
    pool = ThreadPoolExecutor(max_workers=1)
    try:
        return bool(pool.submit(fn, request).result(timeout=TIMEOUT))
    except (FutureTimeout, Exception):
        return False
    finally:
        pool.shutdown(wait=False)


@router.get("/api/health")
def health(request: Request) -> JSONResponse:
    db = _check(_db_ok, request)
    agent = _check(_agent_ok, request)
    ok = db and agent
    return JSONResponse({"ok": ok, "db": db, "agent": agent}, status_code=200 if ok else 503)
