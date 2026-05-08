from __future__ import annotations
import asyncio
import datetime as dt
import sys
from typing import Optional
from fastapi import APIRouter, HTTPException

from ..config import ROOT
from ..services.env_io import read_env_dict

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import ztb_login  # type: ignore
import zpa_login  # type: ignore

router = APIRouter(prefix="/api/auth", tags=["tokens"])


def _parse_iso(s: str) -> Optional[dt.datetime]:
    if not s or s == "AUTO_POPULATED":
        return None
    try:
        if s.endswith("Z"):
            s = s.replace("Z", "+00:00")
        d = dt.datetime.fromisoformat(s)
        if d.tzinfo is None:
            d = d.replace(tzinfo=dt.timezone.utc)
        return d
    except Exception:
        return None


def _status(token: str, expires_iso: str) -> dict:
    has_token = bool(token) and token != "AUTO_POPULATED"
    exp = _parse_iso(expires_iso)
    now = dt.datetime.now(dt.timezone.utc)
    seconds_remaining = int((exp - now).total_seconds()) if exp else None
    return {
        "has_token": has_token,
        "expires_at": exp.isoformat() if exp else None,
        "seconds_remaining": seconds_remaining,
        "expired": (seconds_remaining is not None and seconds_remaining <= 0),
    }


@router.get("/status")
def status():
    env = read_env_dict()
    return {
        "ztb": _status(env.get("BEARER", ""), env.get("BEARER_EXPIRES_AT", "")),
        "zpa": _status(env.get("ZPA_BEARER", ""), env.get("ZPA_BEARER_EXPIRES_AT", "")),
        "ztb_configured": bool(env.get("ZTB_API_BASE")) and bool(env.get("API_KEY")),
        "zpa_configured": (
            (env.get("ZPA_ENABLED", "").lower() in ("1", "true", "yes"))
            and bool(env.get("ZPA_CLIENT_ID"))
            and bool(env.get("ZPA_CLIENT_SECRET"))
            and bool(env.get("ZPA_BASE_URL"))
        ),
    }


@router.post("/refresh/ztb")
async def refresh_ztb():
    loop = asyncio.get_running_loop()
    try:
        token, exp = await loop.run_in_executor(
            None, lambda: ztb_login.ztb_login(write_env=True, quiet=True)
        )
    except SystemExit as e:
        raise HTTPException(400, f"ZTB login failed: {e}")
    except Exception as e:
        raise HTTPException(500, f"ZTB login error: {e}")
    return {"ok": True, "expires_at": exp}


@router.post("/refresh/zpa")
async def refresh_zpa():
    loop = asyncio.get_running_loop()
    try:
        token, exp = await loop.run_in_executor(
            None, lambda: zpa_login.zpa_login(write_env=True, quiet=True)
        )
    except SystemExit as e:
        raise HTTPException(400, f"ZPA login failed: {e}")
    except Exception as e:
        raise HTTPException(500, f"ZPA login error: {e}")
    return {"ok": True, "expires_at": exp}
