from __future__ import annotations
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from .. import auth, db

router = APIRouter(prefix="/api/sites/{site_id}/vlans", tags=["vlans"])


class VlanRow(BaseModel):
    name: str = ""
    tag: str = ""
    subnet: str = ""
    default_gateway: str = ""
    dhcp_start: str = ""
    dhcp_end: str = ""
    dhcp_service: str = "inherit"
    interface: str = ""
    zone: str = "LAN Zone"
    enabled: bool | int | str = True
    share_over_vpn: bool | int | str = False


class VlanReplace(BaseModel):
    rows: List[VlanRow]


def _ensure_site_access(site_id: int, user: Dict[str, Any]) -> None:
    site = db.get_site(site_id)
    if not site:
        raise HTTPException(404, "site not found")
    if user.get("role") != "admin" and site.get("owner_user_id") != user.get("user_id"):
        raise HTTPException(404, "site not found")


@router.get("")
def list_vlans(site_id: int, user: Dict[str, Any] = Depends(auth.current_user)):
    _ensure_site_access(site_id, user)
    return {"rows": db.list_vlans(site_id)}


@router.put("")
def replace_vlans(
    site_id: int, payload: VlanReplace, user: Dict[str, Any] = Depends(auth.current_user)
):
    _ensure_site_access(site_id, user)
    rows: List[Dict] = [r.model_dump() for r in payload.rows]
    n = db.replace_vlans(site_id, rows)
    return {"ok": True, "count": n}
