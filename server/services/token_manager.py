"""
Background token manager.

Keeps the ZTB and ZPA bearer tokens fresh without user intervention:
- Loops every TICK_SECONDS and refreshes any token that is missing or within
  EXPIRY_BUFFER_SECONDS of expiring.
- `prime_now()` triggers an immediate (async) refresh — call after .env saves.
"""
from __future__ import annotations
import asyncio
import datetime as dt
import sys
import threading
from typing import Optional

from ..config import ROOT
from .env_io import read_env_dict

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import ztb_login  # type: ignore
import zpa_login  # type: ignore

TICK_SECONDS = 60
EXPIRY_BUFFER_SECONDS = 300  # refresh if < 5 minutes remaining

# Per-target locks so concurrent triggers don't double-refresh
_ztb_lock = threading.Lock()
_zpa_lock = threading.Lock()

# The asyncio event loop, captured at startup. We need it because prime_now()
# may be called from a sync route handler running in a worker thread.
_loop: Optional[asyncio.AbstractEventLoop] = None


def attach_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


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


def _seconds_remaining(expires_iso: str) -> Optional[int]:
    exp = _parse_iso(expires_iso)
    if not exp:
        return None
    return int((exp - dt.datetime.now(dt.timezone.utc)).total_seconds())


def _needs_refresh(token: str, expires_iso: str) -> bool:
    if not token or token == "AUTO_POPULATED":
        return True
    sr = _seconds_remaining(expires_iso)
    if sr is None:
        # Have a token but no expiry — leave it alone
        return False
    return sr < EXPIRY_BUFFER_SECONDS


def _ztb_configured(env: dict) -> bool:
    return bool(env.get("ZTB_API_BASE")) and bool(env.get("API_KEY"))


def _zpa_configured(env: dict) -> bool:
    return (
        env.get("ZPA_ENABLED", "").lower() in ("1", "true", "yes")
        and bool(env.get("ZPA_CLIENT_ID"))
        and bool(env.get("ZPA_CLIENT_SECRET"))
        and bool(env.get("ZPA_BASE_URL"))
    )


def refresh_ztb_if_needed(force: bool = False) -> bool:
    """Synchronous; call from a thread executor. Returns True if refreshed."""
    if not _ztb_lock.acquire(blocking=False):
        return False
    try:
        env = read_env_dict()
        if not _ztb_configured(env):
            return False
        if not force and not _needs_refresh(env.get("BEARER", ""), env.get("BEARER_EXPIRES_AT", "")):
            return False
        try:
            ztb_login.ztb_login(write_env=True, quiet=True)
            print("[token-manager] ZTB token refreshed", flush=True)
            return True
        except SystemExit as e:
            print(f"[token-manager] ZTB refresh failed: {e}", flush=True)
        except Exception as e:
            print(f"[token-manager] ZTB refresh error: {e}", flush=True)
        return False
    finally:
        _ztb_lock.release()


def refresh_zpa_if_needed(force: bool = False) -> bool:
    if not _zpa_lock.acquire(blocking=False):
        return False
    try:
        env = read_env_dict()
        if not _zpa_configured(env):
            return False
        if not force and not _needs_refresh(env.get("ZPA_BEARER", ""), env.get("ZPA_BEARER_EXPIRES_AT", "")):
            return False
        try:
            zpa_login.zpa_login(write_env=True, quiet=True)
            print("[token-manager] ZPA token refreshed", flush=True)
            return True
        except SystemExit as e:
            print(f"[token-manager] ZPA refresh failed: {e}", flush=True)
        except Exception as e:
            print(f"[token-manager] ZPA refresh error: {e}", flush=True)
        return False
    finally:
        _zpa_lock.release()


async def auto_refresh_loop() -> None:
    """Run forever; refresh tokens shortly before they expire."""
    loop = asyncio.get_running_loop()
    while True:
        try:
            await loop.run_in_executor(None, refresh_ztb_if_needed, False)
            await loop.run_in_executor(None, refresh_zpa_if_needed, False)
        except Exception as e:
            print(f"[token-manager] tick error: {e}", flush=True)
        await asyncio.sleep(TICK_SECONDS)


def prime_now() -> None:
    """Schedule an immediate, non-blocking refresh on the running loop.

    Safe to call from any thread — schedules onto the captured event loop.
    """
    loop = _loop
    if loop is None:
        # Fallback when no loop has been attached (e.g. CLI use of this module).
        try:
            refresh_ztb_if_needed(False)
            refresh_zpa_if_needed(False)
        except Exception as e:
            print(f"[token-manager] prime_now sync error: {e}", flush=True)
        return
    loop.call_soon_threadsafe(lambda: loop.run_in_executor(None, refresh_ztb_if_needed, False))
    loop.call_soon_threadsafe(lambda: loop.run_in_executor(None, refresh_zpa_if_needed, False))
