from __future__ import annotations
import asyncio
import sys
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from .. import auth, db
from ..config import ROOT

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import bulk_create  # type: ignore
import pull_site  # type: ignore

router = APIRouter(prefix="/api/sites", tags=["sites"])


class SiteUpsert(BaseModel):
    site_name: str
    template_name: Optional[str] = ""
    template_id: Optional[str] = ""
    gateway_name: Optional[str] = ""
    gateway_name_b: Optional[str] = ""
    city: Optional[str] = ""
    country: Optional[str] = ""
    tz: Optional[str] = ""
    wan0_ip: Optional[str] = ""
    wan0_mask: Optional[str] = ""
    wan0_gw: Optional[str] = ""
    wan1_ip: Optional[str] = ""
    wan1_mask: Optional[str] = ""
    wan1_gw: Optional[str] = ""
    wan_dns: Optional[str] = ""
    private_dns: Optional[str] = ""
    dhcp_server_ip: Optional[str] = ""
    dhcp_service_mode: Optional[str] = ""
    zia_location_name: Optional[str] = ""
    wan_interface_name: Optional[str] = ""
    wan1_interface_name: Optional[str] = ""
    vrrp_link_interface: Optional[str] = ""
    vrrp_track_extra: Optional[str] = ""
    vrrp_vrid: Optional[str] = ""
    post: Optional[Any] = 0
    appc_provision: Optional[Any] = 0


class SitePatch(BaseModel):
    template_name: Optional[str] = None
    template_id: Optional[str] = None
    gateway_name: Optional[str] = None
    gateway_name_b: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    tz: Optional[str] = None
    wan0_ip: Optional[str] = None
    wan0_mask: Optional[str] = None
    wan0_gw: Optional[str] = None
    wan1_ip: Optional[str] = None
    wan1_mask: Optional[str] = None
    wan1_gw: Optional[str] = None
    wan_dns: Optional[str] = None
    private_dns: Optional[str] = None
    dhcp_server_ip: Optional[str] = None
    dhcp_service_mode: Optional[str] = None
    zia_location_name: Optional[str] = None
    wan_interface_name: Optional[str] = None
    wan1_interface_name: Optional[str] = None
    vrrp_link_interface: Optional[str] = None
    vrrp_track_extra: Optional[str] = None
    vrrp_vrid: Optional[str] = None
    post: Optional[Any] = None
    appc_provision: Optional[Any] = None


def _can_access_site(site: Dict[str, Any], user: Dict[str, Any]) -> bool:
    if user.get("role") == "admin":
        return True
    return site.get("owner_user_id") == user.get("user_id")


def _ensure_access(site_id: int, user: Dict[str, Any]) -> Dict[str, Any]:
    site = db.get_site(site_id)
    if not site:
        raise HTTPException(404, "site not found")
    if not _can_access_site(site, user):
        # Hide existence from non-owners
        raise HTTPException(404, "site not found")
    return site


@router.get("")
def list_sites(user: Dict[str, Any] = Depends(auth.current_user)):
    if user.get("role") == "admin":
        return {"rows": db.list_sites()}
    return {"rows": db.list_sites(owner_user_id=int(user["user_id"]))}


@router.get("/{site_id}")
def get_site(site_id: int, user: Dict[str, Any] = Depends(auth.current_user)):
    site = _ensure_access(site_id, user)
    site["vlans"] = db.list_vlans(site_id)
    return site


@router.post("")
def create_site(payload: SiteUpsert, user: Dict[str, Any] = Depends(auth.current_user)):
    # If a site with this name already exists owned by someone else, refuse.
    existing = db.get_site_by_name(payload.site_name)
    if existing and not _can_access_site(existing, user):
        raise HTTPException(409, f"a site named '{payload.site_name}' already exists and belongs to another user")
    site_id = db.upsert_site(payload.model_dump(), owner_user_id=int(user["user_id"]))
    return db.get_site(site_id)


@router.patch("/{site_id}")
def patch_site(
    site_id: int, payload: SitePatch, user: Dict[str, Any] = Depends(auth.current_user)
):
    _ensure_access(site_id, user)
    fields = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    db.update_site(site_id, fields)
    return db.get_site(site_id)


@router.delete("/{site_id}")
async def delete_site(
    site_id: int,
    decommission: bool = True,
    user: Dict[str, Any] = Depends(auth.current_user),
):
    """Delete a local site row. By default also decommissions it from the ZTB tenant."""
    site = _ensure_access(site_id, user)
    name = (site.get("site_name") or "").strip()
    remote_info: Dict[str, Any] = {"attempted": False}

    if decommission and name:
        loop = asyncio.get_running_loop()
        try:
            remote_info = await loop.run_in_executor(None, pull_site.delete_site_by_name, name)
        except Exception as e:
            raise HTTPException(502, f"Couldn't reach ZTB to decommission: {e}")
        remote_info["attempted"] = True
        if remote_info.get("found"):
            sc = remote_info.get("status_code")
            body = (remote_info.get("body") or "").lower()
            if sc not in (200, 202, 204):
                # 400 + "not Found!" — the tenant raced us; treat as success
                if not (sc == 400 and "not found" in body):
                    raise HTTPException(int(sc), f"Tenant delete failed: {remote_info.get('body')}")
                remote_info["already_deleted"] = True

    if not db.delete_site(site_id):
        raise HTTPException(404, "site not found")
    return {"ok": True, "remote": remote_info}


@router.get("/{site_id}/activation")
async def site_activation(site_id: int, user: Dict[str, Any] = Depends(auth.current_user)):
    site = _ensure_access(site_id, user)

    name = (site.get("site_name") or "").strip()
    if not name:
        raise HTTPException(400, "site has no site_name")

    loop = asyncio.get_running_loop()

    def _work() -> List[Dict[str, str]]:
        bulk_create._ensure_state()
        all_sites = pull_site.list_all_sites_v2() or []
        target = None
        wanted = name.lower()
        for s in all_sites:
            if (s.get("display_name") or s.get("name") or "").strip().lower() == wanted:
                target = s
                break
        if not target:
            raise RuntimeError(f"remote site '{name}' not found in tenant")
        site_uuid = target.get("id")
        if not site_uuid:
            raise RuntimeError(f"remote site '{name}' has no UUID")
        rows = bulk_create.fetch_gateway_activation(str(site_uuid))
        out: List[Dict[str, str]] = []
        for g in rows:
            link = g.get("activation_link") or ""
            out.append({
                "gateway_name": g.get("gateway_name") or g.get("display_name") or "",
                "gateway_id": g.get("gateway_id", ""),
                "gateway_ip": g.get("gateway_ip_address", ""),
                "activation_link": link,
                "activation_code": bulk_create._extract_activation_code(link) if link else "",
                "running_version": g.get("running_version", ""),
                "operational_state": g.get("operational_state", ""),
                "health_color": g.get("health_color", ""),
            })
        return out

    try:
        gateways = await loop.run_in_executor(None, _work)
    except RuntimeError as e:
        raise HTTPException(404, str(e))
    except Exception as e:
        raise HTTPException(502, f"ZTB API error: {e}")

    return {"site_id": site_id, "site_name": name, "gateways": gateways}
