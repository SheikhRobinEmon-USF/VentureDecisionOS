from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .api.v1.routes import router
from .config import get_settings
from .db.session import get_engine
from .workers.research_worker import WorkerThread

log = logging.getLogger("venture_os")


@asynccontextmanager
async def lifespan(app: FastAPI):
    worker = None
    if get_settings().run_worker_in_process:
        worker = WorkerThread(get_engine())
        worker.start()
    yield
    if worker:
        worker.stop_event.set()


app = FastAPI(title="Venture Decision OS API", version="0.1.0", lifespan=lifespan)
settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
    allow_credentials=False,
)
app.include_router(router)


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/healthz")
def healthz() -> JSONResponse:
    db_ok = True
    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    body = {
        "status": "ok" if db_ok else "degraded",
        "database": "ok" if db_ok else "unavailable",
        "mode": settings.app_mode,
        "time": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    return JSONResponse(body, status_code=200 if db_ok else 503)
