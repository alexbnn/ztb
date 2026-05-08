from __future__ import annotations
import asyncio
import json
import random
import sys
from typing import Any, Dict, List
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..config import ROOT
from .. import auth, db

# (city, ZIA timezone enum) — used to auto-populate location data on clone
US_CITIES: List[tuple[str, str]] = [
    ("New York", "UNITED_STATES_AMERICA_NEW_YORK"),
    ("Boston", "UNITED_STATES_AMERICA_NEW_YORK"),
    ("Philadelphia", "UNITED_STATES_AMERICA_NEW_YORK"),
    ("Atlanta", "UNITED_STATES_AMERICA_NEW_YORK"),
    ("Miami", "UNITED_STATES_AMERICA_NEW_YORK"),
    ("Washington", "UNITED_STATES_AMERICA_NEW_YORK"),
    ("Chicago", "UNITED_STATES_AMERICA_CHICAGO"),
    ("Dallas", "UNITED_STATES_AMERICA_CHICAGO"),
    ("Houston", "UNITED_STATES_AMERICA_CHICAGO"),
    ("Austin", "UNITED_STATES_AMERICA_CHICAGO"),
    ("Minneapolis", "UNITED_STATES_AMERICA_CHICAGO"),
    ("Nashville", "UNITED_STATES_AMERICA_CHICAGO"),
    ("Denver", "UNITED_STATES_AMERICA_DENVER"),
    ("Salt Lake City", "UNITED_STATES_AMERICA_DENVER"),
    ("Albuquerque", "UNITED_STATES_AMERICA_DENVER"),
    ("San Francisco", "UNITED_STATES_AMERICA_LOS_ANGELES"),
    ("Los Angeles", "UNITED_STATES_AMERICA_LOS_ANGELES"),
    ("Seattle", "UNITED_STATES_AMERICA_LOS_ANGELES"),
    ("Portland", "UNITED_STATES_AMERICA_LOS_ANGELES"),
    ("San Diego", "UNITED_STATES_AMERICA_LOS_ANGELES"),
    ("Phoenix", "UNITED_STATES_AMERICA_PHOENIX"),
]

# Make the project root importable so we can pull in bulk_create / pull_site
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import bulk_create  # type: ignore
import pull_site  # type: ignore

router = APIRouter(tags=["deploy"])


@router.websocket("/api/deploy/ws")
async def deploy_ws(ws: WebSocket):
    """
    Bidirectional WebSocket. Authenticated via the same session cookie as REST.
    Non-admin users can only clone sites in their allowlist.
    """
    # Authenticate from the session cookie (Starlette exposes cookies on websockets)
    token = ws.cookies.get(auth.SESSION_COOKIE)
    user = auth.lookup_session(token or "")
    if not user:
        await ws.close(code=4401)  # custom: unauthenticated
        return

    await ws.accept()
    loop = asyncio.get_running_loop()
    try:
        while True:
            try:
                raw = await ws.receive_text()
            except WebSocketDisconnect:
                return
            try:
                cmd = json.loads(raw)
            except Exception:
                await ws.send_json({"type": "error", "data": "invalid JSON"})
                continue

            action = cmd.get("action") or ""
            queue: asyncio.Queue[str | None] = asyncio.Queue()

            def emit(line: str) -> None:
                # Called from the worker thread; schedule onto the loop
                loop.call_soon_threadsafe(queue.put_nowait, line)

            await ws.send_json({"type": "start", "data": f"action={action}"})

            async def pump() -> None:
                while True:
                    line = await queue.get()
                    if line is None:
                        break
                    await ws.send_json({"type": "line", "data": line})

            pump_task = asyncio.create_task(pump())

            try:
                result: Any = None
                if action == "bulk_create":
                    debug = bool(cmd.get("debug"))
                    auto = bool(cmd.get("auto_deploy_after_dry_run"))
                    # Admins deploy everything; users only sites they own.
                    owner_filter = None if user["role"] == "admin" else int(user["user_id"])
                    sites_for_deploy = db.list_sites(owner_user_id=owner_filter)
                    if auto:
                        emit("──────── DRY RUN ────────")
                        dry_result = await loop.run_in_executor(
                            None,
                            lambda: bulk_create.deploy_from_data(
                                sites_for_deploy,
                                db.vlans_for_site_name,
                                dry_run=True,
                                debug=debug,
                                emit=emit,
                            ),
                        )
                        deploy_result: Dict[str, Any] | None = None
                        if dry_result.get("fail", 0) == 0 and dry_result.get("ok", 0) > 0:
                            emit("")
                            emit("──────── DEPLOYING ────────")
                            deploy_result = await loop.run_in_executor(
                                None,
                                lambda: bulk_create.deploy_from_data(
                                    sites_for_deploy,
                                    db.vlans_for_site_name,
                                    dry_run=False,
                                    debug=debug,
                                    emit=emit,
                                ),
                            )
                        elif dry_result.get("fail", 0) > 0:
                            emit("")
                            emit("❌ Dry run reported failures — real deploy was NOT attempted.")
                        result = {"dry_run": dry_result, "deploy": deploy_result, "ok": (deploy_result or {}).get("fail", 1) == 0 if deploy_result else False}
                    else:
                        result = await loop.run_in_executor(
                            None,
                            lambda: bulk_create.deploy_from_data(
                                sites_for_deploy,
                                db.vlans_for_site_name,
                                dry_run=bool(cmd.get("dry_run")),
                                debug=debug,
                                emit=emit,
                            ),
                        )
                elif action == "deploy_site":
                    site_id_raw = cmd.get("site_id")
                    if site_id_raw is None:
                        raise ValueError("site_id is required")
                    site = db.get_site(int(site_id_raw))
                    if not site:
                        raise ValueError(f"site {site_id_raw} not found")
                    if user["role"] != "admin" and site.get("owner_user_id") != int(user["user_id"]):
                        raise PermissionError("you don't own this site")
                    vlans = db.list_vlans(int(site_id_raw))
                    debug = bool(cmd.get("debug"))
                    auto = bool(cmd.get("auto_deploy_after_dry_run", True))
                    skip_dry_run = bool(cmd.get("skip_dry_run"))

                    dry_result: Dict[str, Any] = {"ok": True, "skipped": True}
                    if not skip_dry_run:
                        emit("──────── DRY RUN ────────")
                        dry_result = await loop.run_in_executor(
                            None,
                            lambda: bulk_create.deploy_one_from_data(
                                site, vlans, dry_run=True, debug=debug, emit=emit,
                            ),
                        )
                    deploy_result: Dict[str, Any] | None = None
                    if dry_result.get("ok") and (auto or skip_dry_run):
                        emit("")
                        emit("──────── DEPLOYING ────────")
                        deploy_result = await loop.run_in_executor(
                            None,
                            lambda: bulk_create.deploy_one_from_data(
                                site, vlans, dry_run=False, debug=debug, emit=emit,
                            ),
                        )
                    elif not dry_result.get("ok"):
                        emit("")
                        emit("❌ Dry run failed — real deploy was NOT attempted.")
                    result = {
                        "site_id": int(site_id_raw),
                        "site_name": site.get("site_name"),
                        "dry_run": dry_result,
                        "deploy": deploy_result,
                        "ok": (deploy_result or {}).get("ok") if deploy_result else dry_result.get("ok"),
                    }
                elif action == "pull_site":
                    site_name = (cmd.get("site_name") or "").strip()
                    if not site_name:
                        raise ValueError("site_name is required")
                    if not auth.can_user_clone(int(user["user_id"]), user["role"], site_name):
                        raise PermissionError(f"You don't have permission to clone '{site_name}'.")
                    override_name = (cmd.get("override_name") or "").strip()
                    site_row, vlan_rows = await loop.run_in_executor(
                        None,
                        lambda: pull_site.pull_site_data(
                            site_name,
                            include_wan=bool(cmd.get("include_wan")),
                            include_ha=bool(cmd.get("include_ha")),
                            emit=emit,
                        ),
                    )
                    if override_name:
                        original = site_row.get("site_name", "")
                        site_row["site_name"] = override_name
                        emit(f"   Renaming locally: '{original}' → '{override_name}'")

                    # Always create a brand-new ZIA location named after the site, with
                    # a randomly chosen US city/timezone so each clone is uniquely
                    # placed and the SendLocationRequest payload is complete.
                    site_row["zia_location_name"] = site_row.get("site_name", "")
                    rand_city, rand_tz = random.choice(US_CITIES)
                    site_row["city"] = rand_city
                    site_row["country"] = "United States"
                    site_row["tz"] = rand_tz
                    emit(f"   ZIA location: '{site_row['zia_location_name']}' · {rand_city}, US · tz={rand_tz}")

                    # Apply gateway naming convention: SITENAME-gw-st (standalone)
                    # or SITENAME-01-gw-st / SITENAME-02-gw-st (HA).
                    effective_name = (site_row.get("site_name") or "").strip()
                    if effective_name:
                        is_ha = bool((site_row.get("gateway_name_b") or "").strip())
                        if is_ha:
                            new_a = f"{effective_name}-01-gw-st"
                            new_b = f"{effective_name}-02-gw-st"
                            old_a = site_row.get("gateway_name") or ""
                            old_b = site_row.get("gateway_name_b") or ""
                            site_row["gateway_name"] = new_a
                            site_row["gateway_name_b"] = new_b
                            emit(f"   Gateway A: '{old_a}' → '{new_a}'")
                            emit(f"   Gateway B: '{old_b}' → '{new_b}'")
                        else:
                            new_gw = f"{effective_name}-gw-st"
                            old_gw = site_row.get("gateway_name") or ""
                            site_row["gateway_name"] = new_gw
                            site_row["gateway_name_b"] = ""
                            emit(f"   Gateway:   '{old_gw}' → '{new_gw}'")

                    # Refuse to overwrite a site owned by someone else.
                    target_name = site_row.get("site_name", "").strip()
                    existing = db.get_site_by_name(target_name) if target_name else None
                    if existing and user["role"] != "admin" and existing.get("owner_user_id") != int(user["user_id"]):
                        raise PermissionError(
                            f"a site named '{target_name}' already exists and belongs to another user. "
                            "Choose a different local name."
                        )
                    site_id = db.upsert_site(site_row, owner_user_id=int(user["user_id"]))
                    db.replace_vlans(site_id, vlan_rows)
                    emit(f"✅ Saved '{site_row['site_name']}' (id={site_id}) with {len(vlan_rows)} VLAN(s).")
                    result = {"site_id": site_id, "vlan_count": len(vlan_rows), "site_name": site_row["site_name"]}
                elif action == "list_remote_sites":
                    rows = await loop.run_in_executor(None, pull_site.list_remote_sites)
                    result = [
                        {
                            "name": r.get("location_display_name") or r.get("site_name") or r.get("location") or "",
                            "site_id": (r.get("cluster_info") or {}).get("site_id") or r.get("site_id") or r.get("id") or "",
                        }
                        for r in rows
                    ]
                elif action == "list_remote_templates":
                    search = (cmd.get("search") or "").strip()
                    items = await loop.run_in_executor(None, lambda: pull_site.list_remote_templates(search))
                    result = [
                        {"name": t.get("name") or "", "deployment_type": t.get("deployment_type") or "",
                         "platform_type": t.get("platform_type") or "", "id": t.get("id") or ""}
                        for t in items
                    ]
                elif action == "list_remote_locations":
                    items = await loop.run_in_executor(None, pull_site.list_remote_locations)
                    result = [{"name": x.get("name") or "", "id": x.get("id") or ""} for x in items]
                else:
                    raise ValueError(f"unknown action: {action}")
            except Exception as e:
                emit(f"❌ {type(e).__name__}: {e}")
                await queue.put(None)
                await pump_task
                await ws.send_json({"type": "error", "data": str(e)})
                continue

            await queue.put(None)
            await pump_task
            await ws.send_json({"type": "result", "data": result})
            await ws.send_json({"type": "end"})
    except WebSocketDisconnect:
        return
