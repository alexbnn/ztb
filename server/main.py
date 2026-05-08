from __future__ import annotations
import asyncio
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from fastapi import Depends

from .config import STATIC_DIR
from . import auth, db
from .routers import deploy, remote, settings, sites, tokens, users, vlans
from .services.migrate import import_csvs_if_empty
from .services import token_manager

app = FastAPI(title="ZTB Site Automation", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Public + per-route auth: session router (login/logout/me) + admin user mgmt
app.include_router(users.router)
# WebSocket auth handled inside the route (cookie lookup)
app.include_router(deploy.router)
# Authenticated routers — any logged-in user
_auth = [Depends(auth.current_user)]
app.include_router(tokens.router, dependencies=_auth)
app.include_router(sites.router, dependencies=_auth)
app.include_router(vlans.router, dependencies=_auth)
app.include_router(remote.router, dependencies=_auth)
# Admin-only at route level (settings.router uses require_admin internally)
app.include_router(settings.router)


@app.on_event("startup")
async def on_startup() -> None:
    db.init_db()
    auth.bootstrap_admin()
    auth.purge_expired_sessions()
    imported = import_csvs_if_empty()
    if imported:
        print(f"[startup] migrated {imported} site(s) from sites.csv into the database", flush=True)
    token_manager.attach_loop(asyncio.get_running_loop())
    token_manager.prime_now()
    asyncio.create_task(token_manager.auto_refresh_loop())


@app.get("/api/health")
def health():
    return {"ok": True}


# Serve built React app (after `npm run build`).
if STATIC_DIR.exists() and (STATIC_DIR / "index.html").exists():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/")
    @app.get("/{full_path:path}")
    def spa(full_path: str = ""):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404)
        target = STATIC_DIR / full_path
        if full_path and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(STATIC_DIR / "index.html"))
