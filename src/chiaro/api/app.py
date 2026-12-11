"""FastAPI application: JSON API under /api, stills under /stills, the built web app everywhere else."""

from __future__ import annotations

import re
from contextlib import asynccontextmanager
from importlib import resources
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from chiaro import __version__, db
from chiaro.jobs.runner import Runner

from .routes import compare, films, folders, groups, insights, library, matching, system

_STILL_FILE = re.compile(r"^(still-\d{2}\.jpg|sprite\.jpg)$")
_FINGERPRINT = re.compile(r"^[0-9a-f]{24}$")

_NOT_BUILT = """<!doctype html><meta charset="utf-8"><title>Chiaro</title>
<body style="font:16px system-ui;margin:4rem auto;max-width:40rem;line-height:1.5">
<h1>Chiaro API is running</h1><p>The web app has not been built yet. Run
<code>cd web &amp;&amp; npm install &amp;&amp; npm run build</code>, or use <code>npm run dev</code> during
development. The API is at <a href="/api/docs">/api/docs</a>.</p></body>"""


def static_dir() -> Path:
    return Path(str(resources.files("chiaro.api") / "static"))


def create_app(
    data_dir: Path, *, runner: Runner | None = None, start_runner: bool = True, browse_folders: bool = True
) -> FastAPI:
    db.connect(data_dir).close()  # apply migrations once, up front

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if start_runner and app.state.runner is not None:
            app.state.runner.start()
        yield
        if app.state.runner is not None:
            app.state.runner.stop(wait=False)

    app = FastAPI(
        title="Chiaro",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )
    app.state.data_dir = data_dir
    app.state.browse_folders = browse_folders  # off when serving beyond this machine (routes/folders.py)
    app.state.runner = runner if runner is not None else (Runner(data_dir) if start_runner else None)

    for module in (system, library, folders, films, matching, compare, groups, insights):
        app.include_router(module.router, prefix="/api")

    @app.get("/stills/{fingerprint}/{name}", include_in_schema=False)
    def still(fingerprint: str, name: str):
        if not _FINGERPRINT.match(fingerprint) or not _STILL_FILE.match(name):
            raise HTTPException(404, "not found")
        path = data_dir / "stills" / fingerprint / name
        if not path.is_file():
            raise HTTPException(404, "not found")
        return FileResponse(path, headers={"Cache-Control": "public, max-age=86400"})

    web = static_dir()
    if (web / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=web / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith(("api/", "stills/", "assets/")):
            raise HTTPException(404, "not found")
        candidate = (web / path).resolve()
        if path and candidate.is_file() and web.resolve() in candidate.parents:
            return FileResponse(candidate)
        index = web / "index.html"
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return HTMLResponse(_NOT_BUILT)

    return app
