from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from pathlib import Path

from fastapi import Request

from chiaro import db


def data_dir(request: Request) -> Path:
    return request.app.state.data_dir


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    conn = db.connect(request.app.state.data_dir, migrate=False)
    try:
        yield conn
    finally:
        conn.close()


def runner(request: Request):
    return request.app.state.runner
