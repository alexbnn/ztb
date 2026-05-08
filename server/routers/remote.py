from __future__ import annotations
import asyncio
import sys
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException

from ..config import ROOT
from .. import auth, db

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import bulk_create  # type: ignore
import pull_site  # type: ignore

router = APIRouter(prefix="/api/remote", tags=["remote"])


def _gw_index_by_name(rows: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """Index v3/Gateway rows by lowercased site display name for quick lookup."""
    idx: Dict[str, Dict[str, Any]] = {}
    for r in rows or []:
        for key in ("location_display_name", "site_name", "name", "location"):
            v = r.get(key)
            if isinstance(v, str) and v.strip():
                idx[v.strip().lower()] = r
                break
    return idx


def _merge(site_v2: Dict[str, Any], gw: Dict[str, Any] | None) -> Dict[str, Any]:
    name = site_v2.get("display_name") or site_v2.get("name") or ""
    clusters = site_v2.get("clusters") or []
    cluster_id = clusters[0].get("cluster_id") if clusters else ""

    # Pull richer fields from the v3/Gateway match if available
    template_name = ""
    city = ""
    country = ""
    gateway_names: List[str] = []
    if gw:
        ci = gw.get("cluster_info") or {}
        template_name = gw.get("template_name") or ci.get("template_name") or ""
        loc = gw.get("location") if isinstance(gw.get("location"), dict) else {}
        city = (loc or {}).get("city", "") or gw.get("city", "")
        country = (loc or {}).get("country", "") or gw.get("country", "")
        gws = gw.get("gateways") or ci.get("gateways") or []
        if isinstance(gws, list):
            gateway_names = [g.get("gateway_name", "") for g in gws if isinstance(g, dict)]

    return {
        "name": name,
        "site_id": cluster_id or site_v2.get("id") or "",
        "site_uuid": site_v2.get("id") or "",
        "template_name": template_name,
        "city": city,
        "country": country,
        "is_ha": len(gateway_names) >= 2,
        "gateway_names": gateway_names,
        "status": site_v2.get("site_status") or "",
        "dns": site_v2.get("dns") or [],
    }


def _resolve_remote_site_uuid(name: str) -> Optional[str]:
    """Look up the v2/Site UUID for a site by display name."""
    sites = pull_site.list_all_sites_v2() or []
    wanted = name.strip().lower()
    for s in sites:
        nm = (s.get("display_name") or s.get("name") or "").strip().lower()
        if nm == wanted:
            return str(s.get("id") or "")
    return None


@router.delete("/sites/{site_name}")
async def delete_remote_site(
    site_name: str,
    also_local: bool = True,
    _: Dict[str, Any] = Depends(auth.require_admin),
):
    """
    DELETE the site from the ZTB tenant via /api/v2/Site/{uuid}.
    If the site is no longer in the tenant (already deleted, stale UI cache, etc.),
    we still clean up the local DB row so the user gets the intended result.
    """
    loop = asyncio.get_running_loop()

    try:
        remote_result = await loop.run_in_executor(None, pull_site.delete_site_by_name, site_name)
    except Exception as e:
        raise HTTPException(502, f"ZTB API error: {e}")

    deleted_local: List[int] = []
    if also_local:
        local = db.get_site_by_name(site_name)
        if local:
            db.delete_site(int(local["id"]))
            deleted_local.append(int(local["id"]))

    # If the tenant call returned an error (not 4xx 'not found'), surface it
    if remote_result.get("found"):
        sc = remote_result.get("status_code")
        if sc not in (200, 202, 204):
            # 400 + "not Found!" body = already deleted on tenant; treat as success
            body = (remote_result.get("body") or "").lower()
            if sc == 400 and "not found" in body:
                remote_result["already_deleted"] = True
            else:
                raise HTTPException(int(sc), f"ZTB delete failed: {remote_result.get('body')}")

    if not remote_result.get("found") and not deleted_local:
        raise HTTPException(404, f"site '{site_name}' not found in tenant or local DB")

    return {"ok": True, "remote": remote_result, "deleted_local_ids": deleted_local}


@router.get("/zia-locations")
async def remote_zia_locations() -> Dict[str, List[Dict[str, Any]]]:
    """List ZIA locations available in the tenant — used for the ZIA Location autocomplete."""
    loop = asyncio.get_running_loop()
    try:
        items = await loop.run_in_executor(None, pull_site.list_remote_locations)
    except SystemExit as e:
        raise HTTPException(502, f"ZTB API call failed: {e}")
    except Exception as e:
        raise HTTPException(502, f"ZTB API error: {e}")
    out = [{"id": x.get("id", ""), "name": x.get("name", "")} for x in items if x.get("name")]
    out.sort(key=lambda x: x["name"].lower())
    return {"locations": out}


@router.get("/sites")
async def remote_sites(
    user: Dict[str, Any] = Depends(auth.current_user),
) -> Dict[str, List[Dict[str, Any]]]:
    """List all sites in the ZTB tenant — combines /api/v2/Site/ with /api/v3/Gateway for richer fields.

    For non-admins, only sites in the user's permission allowlist are returned.
    """
    loop = asyncio.get_running_loop()
    try:
        sites_v2, gws_v3 = await asyncio.gather(
            loop.run_in_executor(None, pull_site.list_all_sites_v2),
            loop.run_in_executor(None, pull_site.list_remote_sites),
        )
    except SystemExit as e:
        raise HTTPException(502, f"ZTB API call failed: {e}")
    except Exception as e:
        raise HTTPException(502, f"ZTB API error: {e}")

    by_name = _gw_index_by_name(gws_v3)
    merged: List[Dict[str, Any]] = []
    for s in sites_v2 or []:
        name = (s.get("display_name") or s.get("name") or "").strip().lower()
        merged.append(_merge(s, by_name.get(name)))
    merged.sort(key=lambda x: x["name"].lower())

    if user.get("role") != "admin":
        allowed = set(auth.list_user_permissions(int(user["user_id"])))
        # Always let users see the status of sites they themselves own — otherwise
        # the deploy indicator on their Sites page would never light up.
        owned = {s["site_name"] for s in db.list_sites(owner_user_id=int(user["user_id"]))}
        visible = allowed | owned
        merged = [m for m in merged if m["name"] in visible]

    return {"sites": merged}
