from __future__ import annotations
from typing import Any, Dict
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from ..services.env_io import read_env_masked, upsert_env
from ..services import token_manager
from .. import auth

router = APIRouter(prefix="/api/settings", tags=["settings"])


class EnvUpdate(BaseModel):
    updates: Dict[str, str]


@router.get("/env")
def get_env(_: Dict[str, Any] = Depends(auth.require_admin)):
    return {"items": read_env_masked()}


@router.put("/env")
def put_env(payload: EnvUpdate, _: Dict[str, Any] = Depends(auth.require_admin)):
    upsert_env(payload.updates or {})
    token_manager.prime_now()
    return {"ok": True, "items": read_env_masked()}
