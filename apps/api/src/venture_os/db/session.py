from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.engine import Connection

from ..config import get_settings


@lru_cache
def get_engine(url: str | None = None) -> Engine:
    return create_engine(url or get_settings().database_url, pool_pre_ping=True, future=True)


@contextmanager
def transaction(engine: Engine | None = None) -> Iterator[Connection]:
    eng = engine or get_engine()
    with eng.begin() as conn:
        yield conn
