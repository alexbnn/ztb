#!/usr/bin/env python3
# pull_site.py — list sites OR pull one site by name, save VLAN JSON+CSV, and upsert sites.csv
# Author: Mike Dechow (@m1k3d)
# Repo: github.com/m1k3d/ztb-site-automation
# License: MIT
# version: 1.5.0
#
# Usage:
#   python3 pull_site.py                                     # lists sites
#   python3 pull_site.py --site-name "Utrecht-Branch"
#   python3 pull_site.py --site-name "Utrecht-Branch" --include-wan
#   python3 pull_site.py --site-name "Utrecht-Branch" --json-only
#   python3 pull_site.py --site-name "Utrecht-Branch" --include-ha
#   python3 pull_site.py --list-templates [--template-search "zt800"]
#
# Notes:
#   - Saves VLAN definitions to vlans/<site>.json and vlans/<site>.csv
#   - CSV includes "share_over_vpn" (TRUE/FALSE) and "dhcp_service" (on/off/non-airgapped)
#   - CSV "enabled" = TRUE iff status == "provisioned"
#   - By default, WAN VLANs are excluded from the CSV (use --include-wan to include them)
#   - **HA VLANs:** By default, HA internal VLANs (e.g., zone "HA Zone") are excluded from the CSV
#                   because they’re auto-provisioned during site creation and not editable.
#   - Updates or inserts site row into sites.csv for bulk_create.py
#   - Supports HA by adding optional *_b / wan1_* fields when a second gateway is present
#   - **Templates:** `--list-templates` shows name/deployment_type/platform_type/id. Keep template_id blank;
#                   bulk_create resolves ID from template_name at runtime.
#
#   - **Auth QoL (single-run)**:
#       · If BEARER is missing, we call `ztb_login.py`, reload .env, and build the session with the new token.
#       · If any request returns 401 once, we call `ztb_login.py`, update the session header, and retry ONCE.
#       · Messages are visible (no hidden background behavior).

import os, sys, json, csv, argparse, pathlib, subprocess, threading
from typing import Any, Callable, Dict, List, Optional, Tuple
import requests

# ------------------------
# Pluggable logger (thread-local) so the FastAPI server can capture output.
# ------------------------
_emit_local = threading.local()


def set_emit(fn: Optional[Callable[[str], None]]) -> None:
    _emit_local.fn = fn


def _log(*args, **kwargs) -> None:
    fn = getattr(_emit_local, "fn", None)
    if fn is None:
        print(*args, **kwargs)
        return
    sep = kwargs.get("sep", " ")
    line = sep.join(str(a) for a in args)
    try:
        fn(line)
    except Exception:
        print(*args, **kwargs)

# ------------------------
# Paths
# ------------------------
ROOT = pathlib.Path(__file__).resolve().parent
OUT_VLANS_DIR = ROOT / "vlans"
OUT_VLANS_DIR.mkdir(exist_ok=True)
CSV_PATH = ROOT / "sites.csv"
LOGIN_SCRIPT = ROOT / "ztb_login.py"

# ------------------------
# tiny .env loader (no extra deps)
# ------------------------
def load_env_file(path: str = ".env"):
    p = pathlib.Path(path)
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        # allow refresh/overwrite after ztb_login.py runs
        os.environ[k] = v

load_env_file(".env")

# ------------------------
# Env / session
# ------------------------
def _normalize_base_root(raw: str) -> str:
    """Accept root or /api/v3|v2 and return clean ROOT (no trailing slash, no /api/*)."""
    base = (raw or "").strip().rstrip("/")
    if base.endswith("/api/v3") or base.endswith("/api/v2"):
        base = base.rsplit("/api/", 1)[0]
    return base

def _invoke_login() -> bool:
    """Run ztb_login.py and reload .env. Return True if BEARER is now set."""
    if not LOGIN_SCRIPT.exists():
        _log("ERROR: ztb_login.py not found; cannot auto-fetch token.", file=sys.stderr)
        return False
    _log("🔐 BEARER missing — invoking ztb_login.py to obtain a fresh token…")
    try:
        # visible to user
        subprocess.run([sys.executable, str(LOGIN_SCRIPT)], check=True)
    except subprocess.CalledProcessError as e:
        _log(f"ERROR: ztb_login.py failed with exit code {e.returncode}", file=sys.stderr)
        return False
    # reload env so we get the new token immediately
    load_env_file(".env")
    return bool((os.environ.get("BEARER") or "").strip())

def _refresh_bearer_and_update_session(session: requests.Session) -> bool:
    """On 401: run login, reload env, update session header."""
    _log("🔄 401 Unauthorized — refreshing token via ztb_login.py and retrying once…")
    if not _invoke_login():
        _log("ERROR: token refresh failed.", file=sys.stderr)
        return False
    new_bearer = (os.environ.get("BEARER") or "").strip()
    if not new_bearer:
        _log("ERROR: ztb_login.py ran but BEARER is still empty.", file=sys.stderr)
        return False
    session.headers["Authorization"] = f"Bearer {new_bearer}"
    return True

def get_session_and_bases():
    # Prefer ZTB_API_BASE, fallback to legacy ZIA_API_BASE
    base_env = os.environ.get("ZTB_API_BASE") or os.environ.get("ZIA_API_BASE") or ""
    base_root = _normalize_base_root(base_env)
    if not base_root:
        _log("ERROR: Missing ZTB_API_BASE (or legacy ZIA_API_BASE) in environment (.env).", file=sys.stderr)
        sys.exit(1)

    # Ensure a bearer exists BEFORE creating the session header
    if not (os.environ.get("BEARER") or "").strip():
        if not _invoke_login():
            _log("ERROR: BEARER still missing after ztb_login.py.", file=sys.stderr)
            sys.exit(1)

    bearer = (os.environ.get("BEARER") or "").strip()

    base_v3 = f"{base_root}/api/v3"
    base_v2 = f"{base_root}/api/v2"

    # Origin/Referer like the UI (root without "-api.")
    origin_host = base_root.replace("-api.", ".")
    referer_path = os.getenv("ZTB_REFERER_PATH", "/").lstrip("/")
    referer = origin_host + (("" if referer_path == "" else f"{referer_path}/"))

    s = requests.Session()
    s.headers.update({
        "Authorization": f"Bearer {bearer}",  # BEARER here is already ensured/fresh
        "Accept": "application/json",
        "User-Agent": "pull_site.py",
    })

    return s, base_v3, base_v2, origin_host, referer

# Lazily initialized so importing this module doesn't trigger network login.
session: Optional[requests.Session] = None
BASE_V3: str = ""
BASE_V2: str = ""
ORIGIN: str = ""
REFERER: str = ""


def _ensure_state() -> None:
    global session, BASE_V3, BASE_V2, ORIGIN, REFERER
    if session is not None:
        return
    session, BASE_V3, BASE_V2, ORIGIN, REFERER = get_session_and_bases()

# ------------------------
# HTTP helpers (with single-run 401 refresh)
# ------------------------
def _request_with_auto_refresh(method: str, url: str, *, params=None, headers=None, timeout=60, json=None, data=None):
    r = session.request(method, url, params=params, headers=headers, timeout=timeout, json=json, data=data)
    if r.status_code == 401:
        if _refresh_bearer_and_update_session(session):
            r = session.request(method, url, params=params, headers=headers, timeout=timeout, json=json, data=data)
    return r

def get_json(url: str, params: Optional[Dict[str, Any]] = None, headers: Optional[Dict[str, str]] = None) -> Any:
    r = _request_with_auto_refresh("GET", url, params=params, headers=headers, timeout=60)
    if r.status_code != 200:
        raise RuntimeError(f"GET {url} -> {r.status_code} {r.text[:300]}")
    try:
        return r.json()
    except Exception:
        raise ValueError(f"Non-JSON response from {url}: {r.text[:300]}")

def get_json_v3(path: str, params: Optional[Dict[str, Any]] = None) -> Any:
    # Many v3 endpoints prefer the trailing slash (Gateway/ vs Gateway)
    p = path.lstrip("/")
    if not p.endswith("/"):
        p += "/"
    headers = {
        "Accept": "application/json, text/plain, */*",
        "Origin": ORIGIN,
        "Referer": REFERER,
        "X-Requested-With": "XMLHttpRequest",
    }
    return get_json(f"{BASE_V3}/{p}", params=params, headers=headers)

def get_json_v3_no_trailing(path: str, params: Optional[Dict[str, Any]] = None) -> Any:
    # Some endpoints (e.g., /templates) are 404-sensitive to a trailing slash.
    p = path.lstrip("/")
    headers = {
        "Accept": "application/json, text/plain, */*",
        "Origin": ORIGIN,
        "Referer": REFERER,
        "X-Requested-With": "XMLHttpRequest",
    }
    return get_json(f"{BASE_V3}/{p}", params=params, headers=headers)

def get_vlans_v2_network(site_id: str) -> List[Dict[str, Any]]:
    """
    VLANs via /api/v2/Network/?siteId=...
    """
    url = f"{BASE_V2}/Network/"
    params = {"siteId": site_id, "refresh_token": "enabled"}
    headers = {
        "Accept": "application/json, text/plain, */*",
        "Origin": ORIGIN,
        "Referer": REFERER,
    }
    data = get_json(url, params=params, headers=headers)
    # Normalize: {result:{rows:[...]}} OR {rows:[...]} OR [...]
    if isinstance(data, dict):
        rows = data.get("rows") or data.get("result", {}).get("rows")
        return rows or []
    if isinstance(data, list):
        return data
    return []

# ------------------------
# Data access
# ------------------------
def list_gateways_rows() -> List[Dict[str, Any]]:
    data = get_json_v3("Gateway", params={
        "gateway_type": "isolation",
        "sortdir": "asc",
        "sort": "location",
        "search": "",
        "page": 0,
        "limit": "100",
        "refresh_token": "enabled",
    })
    if isinstance(data, dict):
        if isinstance(data.get("rows"), list):
            return data["rows"]
        if isinstance(data.get("result"), dict) and isinstance(data["result"].get("rows"), list):
            return data["result"]["rows"]
    raise ValueError("Unexpected /Gateway response; could not find rows list.")

# ---- Templates API (no trailing slash) ----
def fetch_templates(search: str = "") -> List[Dict[str, Any]]:
    params = {
        "sortdir": "asc",
        "sort": "name",
        "size": "100",
        "search": search or "",
        "page": 0,
        "refresh_token": "enabled",
    }
    data = get_json_v3_no_trailing("templates", params=params)
    if isinstance(data, dict):
        if isinstance(data.get("result"), list):
            return data["result"]
        if isinstance(data.get("rows"), list):
            return data["rows"]
    if isinstance(data, list):
        return data
    return []

def print_templates(templates: List[Dict[str, Any]]):
    if not templates:
        _log("No templates found.")
        return
    hdr = f"{'name':40}  {'deployment_type':18}  {'platform_type':10}  {'id'}"
    _log(hdr)
    _log("-" * len(hdr))
    for t in templates:
        name = (t.get("name") or "")[:40]
        dep  = (t.get("deployment_type") or "")[:18]
        plat = (t.get("platform_type") or "")[:10]
        tid  = t.get("id") or ""
        _log(f"{name:40}  {dep:18}  {plat:10}  {tid}")

# ---- Locations API (settings/locations) ----
def fetch_locations() -> List[Dict[str, Any]]:
    # Based on user screenshot: GET /api/v3/settings/locations?no_cache=true&refresh_token=enabled
    params = {
        "no_cache": "true",
        "refresh_token": "enabled",
    }
    data = get_json_v3_no_trailing("settings/locations", params=params)
    if isinstance(data, dict):
        return data.get("locations", [])
    return []

def print_locations(locations: List[Dict[str, Any]]):
    if not locations:
        _log("No locations found.")
        return
    hdr = f"{'name':40}  {'id'}"
    _log(hdr)
    _log("-" * len(hdr))
    # Sort by name for nicer output
    for loc in sorted(locations, key=lambda x: (x.get("name") or "").lower()):
        name = (loc.get("name") or "")[:40]
        lid  = loc.get("id") or ""
        _log(f"{name:40}  {lid}")

def print_site_list(rows: List[Dict[str, Any]]):
    _log("Available sites:")
    _log("-" * 60)
    for r in rows:
        name = r.get("location_display_name") or r.get("site_name") or r.get("location") or "-"
        site_id = (r.get("cluster_info") or {}).get("site_id") or r.get("site_id") or r.get("id") or "-"
        _log(f"{name:30}  site_id={site_id}")
    _log("-" * 60)
    _log('Run: python3 pull_site.py --site-name "Utrecht-Branch"')

def match_row_by_name(rows: List[Dict[str, Any]], site_name: str) -> Optional[Dict[str, Any]]:
    wanted = site_name.strip().lower()
    fields = ["location_display_name", "site_name", "zia_location_name", "name", "location"]
    for r in rows:
        for f in fields:
            v = r.get(f)
            if isinstance(v, str) and v.strip().lower() == wanted:
                return r
    return None

# ------------------------
# VLAN CSV conversion
# ------------------------
VLAN_CSV_FIELDS = [
    "name", "tag", "subnet", "default_gateway", "dhcp_start", "dhcp_end",
    "interface", "zone", "enabled", "share_over_vpn", "dhcp_service"
]

def _split_range(d: Dict[str, Any]) -> Tuple[str, str]:
    r = d.get("range_list")
    if isinstance(r, list) and r and isinstance(r[0], list) and len(r[0]) == 2:
        a, b = r[0][0] or "", r[0][1] or ""
        return (a, b)
    dr = d.get("dhcp_range")
    if isinstance(dr, str) and "-" in dr:
        a, b = dr.split("-", 1)
        return (a.strip(), b.strip())
    return ("", "")

def _map_dhcp_service_for_csv(raw: Optional[str]) -> str:
    if not raw:
        return ""
    raw = str(raw).strip().lower()
    if raw == "inherit":
        return "on"
    if raw == "no_dhcp":
        return "off"
    if raw == "non-airgapped":
        return "non-airgapped"
    return raw

def vlans_to_csv_rows(vlans: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    for v in vlans:
        name   = (v.get("display_name") or v.get("name") or "").strip()
        tag    = str(v.get("tag") or "").strip()
        subnet = str(v.get("subnet") or "").strip()
        iface  = (v.get("interface") or "").strip()
        zone   = (v.get("zone") or "").strip()

        gw = (v.get("default_gateway") or "").strip()
        if not gw:
            gw = (v.get("start_ip") or "").strip()
            if not gw:
                a, _ = _split_range(v)
                gw = a

        dhcp_start, dhcp_end = _split_range(v)
        status = (v.get("status") or "").strip().lower()
        enabled = "TRUE" if status == "provisioned" else "FALSE"
        share_over_vpn = "TRUE" if bool(v.get("share_over_vpn", False)) else "FALSE"
        dhcp_service_disp = _map_dhcp_service_for_csv(v.get("dhcp_service"))

        out.append({
            "name": name,
            "tag": tag,
            "subnet": subnet,
            "default_gateway": gw,
            "dhcp_start": dhcp_start,
            "dhcp_end": dhcp_end,
            "interface": iface,
            "zone": zone,
            "enabled": enabled,
            "share_over_vpn": share_over_vpn,
            "dhcp_service": dhcp_service_disp,
        })
    return out

def write_vlans_csv(vlans: List[Dict[str, Any]], path: pathlib.Path):
    rows = vlans_to_csv_rows(vlans)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=VLAN_CSV_FIELDS)
        w.writeheader()
        w.writerows(rows)

# ------------------------
# sites.csv helpers (HA columns supported, no LAN column)
# ------------------------
# ------------------------
# sites.csv helpers (HA columns supported, no LAN column)
# ------------------------
CSV_HEADER = (
    "site_name,gateway_name,gateway_name_b,city,country,"
    "wan0_ip,wan0_mask,wan0_gw,wan1_ip,wan1_mask,wan1_gw,"
    "template_name,template_id,wan_dns,private_dns,dhcp_server_ip,zia_location_name,"
    "wan_interface_name,wan1_interface_name,vlans_file,post,appc_provision\n"
)

def ensure_sites_csv_header():
    if not CSV_PATH.exists():
        CSV_PATH.write_text(CSV_HEADER, encoding="utf-8")

def upsert_sites_csv_row(row: Dict[str, str]):
    ensure_sites_csv_header()
    existing: List[Dict[str, str]] = []
    if CSV_PATH.exists():
        with open(CSV_PATH, newline="", encoding="utf-8") as f:
            existing = list(csv.DictReader(f))

    out: List[Dict[str, str]] = []
    seen = False
    for r in existing:
        if r.get("site_name", "").strip().lower() == row["site_name"].strip().lower():
            out.append(row); seen = True
        else:
            out.append(r)
    if not seen:
        out.append(row)

    with open(CSV_PATH, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(out[0].keys()))
        writer.writeheader()
        writer.writerows(out)

# ------------------------
# helpers
# ------------------------
def is_wan_vlan(v: Dict[str, Any]) -> bool:
    zone = (v.get("zone") or "").strip().lower()
    if zone.startswith("wan"):
        return True
    name = (v.get("display_name") or v.get("name") or "").strip().lower()
    if name.startswith("wan"):
        return True
    return False

def is_ha_internal_vlan(v: Dict[str, Any]) -> bool:
    zone = (v.get("zone") or "").strip().lower()
    if zone.startswith("ha"):
        return True
    name = (v.get("display_name") or v.get("name") or "").strip().lower()
    tag  = str(v.get("tag") or "").strip()
    if name.startswith("ha-") and tag == "1":
        return True
    return False

def get_private_dns_members(site_id: str) -> str:
    """
    Fetch Private DNS members for the site from System-Private-DNS-Servers-Group.
    Returns comma-separated list of IPs (without /32).
    """
    url = f"{BASE_V2}/group-membership"
    params = {
        "site_id": site_id,
        "group_name": "System-Private-DNS-Servers-Group",
        "refresh_token": "enabled"
    }
    headers = {
        "Accept": "application/json, text/plain, */*",
        "Origin": ORIGIN,
        "Referer": REFERER,
    }
    
    try:
        data = get_json(url, params=params, headers=headers)
        # Response structure: {"member_attributes": {"ip_prefix": ["1.2.3.4/32", ...]}}
        if isinstance(data, dict):
            attrs = data.get("member_attributes", {})
            prefixes = attrs.get("ip_prefix", [])
            if isinstance(prefixes, list):
                # Strip /32 for CSV readability
                ips = [p.split("/")[0] for p in prefixes if isinstance(p, str)]
                return ",".join(ips)
    except Exception as e:
        _log(f"WARN: Failed to fetch Private DNS members: {e}", file=sys.stderr)
    
    return ""

# ------------------------
# Library entry points (used by FastAPI and CLI)
# ------------------------
def list_remote_sites() -> List[Dict[str, Any]]:
    """Legacy: list sites via /api/v3/Gateway (one row per gateway)."""
    _ensure_state()
    return list_gateways_rows()


def delete_site_by_name(site_name: str) -> Dict[str, Any]:
    """DELETE /api/v2/Site/{uuid} where uuid is resolved by display name.

    Returns: {found: bool, uuid: str, status_code: int, body: str}.
    {found: False} means there's nothing in the tenant to delete (already gone).
    """
    _ensure_state()
    sites = list_all_sites_v2() or []
    wanted = (site_name or "").strip().lower()
    target = None
    for s in sites:
        nm = (s.get("display_name") or s.get("name") or "").strip().lower()
        if nm == wanted:
            target = s
            break
    if not target:
        return {"found": False}
    uuid = target.get("id")
    if not uuid:
        return {"found": False}
    url = f"{BASE_V2}/Site/{uuid}"
    headers = {"Accept": "application/json", "Origin": ORIGIN, "Referer": REFERER}
    r = session.delete(url, params={"refresh_token": "enabled"}, headers=headers, timeout=30)
    return {"found": True, "uuid": str(uuid), "status_code": r.status_code, "body": (r.text or "")[:300]}


def list_all_sites_v2() -> List[Dict[str, Any]]:
    """List sites via /api/v2/Site/ (one row per site, richer fields)."""
    _ensure_state()
    url = f"{BASE_V2}/Site/"
    headers = {
        "Accept": "application/json, text/plain, */*",
        "Origin": ORIGIN,
        "Referer": REFERER,
    }
    data = get_json(url, params={"refresh_token": "enabled"}, headers=headers)
    if isinstance(data, dict):
        if isinstance(data.get("rows"), list):
            return data["rows"]
        if isinstance(data.get("result"), dict) and isinstance(data["result"].get("rows"), list):
            return data["result"]["rows"]
        if isinstance(data.get("result"), list):
            return data["result"]
    if isinstance(data, list):
        return data
    return []


def list_remote_templates(search: str = "") -> List[Dict[str, Any]]:
    _ensure_state()
    return fetch_templates(search)


def list_remote_locations() -> List[Dict[str, Any]]:
    _ensure_state()
    return fetch_locations()


def pull_site_data(
    site_name: str,
    *,
    include_wan: bool = False,
    include_ha: bool = False,
    emit: Optional[Callable[[str], None]] = None,
) -> Tuple[Dict[str, str], List[Dict[str, str]]]:
    """
    Pull a site's config + VLANs from the API and return (site_dict, vlan_dicts).
    Does NOT write any files.
    """
    if emit is not None:
        set_emit(emit)
    try:
        _ensure_state()
        rows = list_gateways_rows()
        row = match_row_by_name(rows, site_name)
        if not row:
            raise ValueError(f"site not found: {site_name}")

        ci = row.get("cluster_info") or {}
        site_id = ci.get("site_id") or row.get("site_id") or row.get("id")
        if not site_id:
            raise ValueError("could not resolve site_id")

        vlans_all = get_vlans_v2_network(str(site_id))
        _log(f"Fetched {len(vlans_all)} VLAN(s) from site {site_name}")

        vlans = list(vlans_all)
        if not include_wan:
            vlans = [v for v in vlans if not is_wan_vlan(v)]
        if not include_ha:
            vlans = [v for v in vlans if not is_ha_internal_vlan(v)]
        vlan_rows = vlans_to_csv_rows(vlans)

        gws = row.get("gateways") or ci.get("gateways") or []
        gw_a = gws[0] if isinstance(gws, list) and len(gws) >= 1 else {}
        gw_b = gws[1] if isinstance(gws, list) and len(gws) >= 2 else {}

        gateway_name_a = row.get("gateway_name") or gw_a.get("gateway_name") or row.get("name") or ""
        gateway_name_b = gw_b.get("gateway_name", "")

        loc = row.get("location") if isinstance(row.get("location"), dict) else {}
        private_dns_ips = get_private_dns_members(str(site_id))

        site_row = {
            "site_name": site_name,
            "gateway_name": gateway_name_a,
            "gateway_name_b": gateway_name_b,
            "city": (loc or {}).get("city", "") or row.get("city", ""),
            "country": (loc or {}).get("country", "") or row.get("country", ""),
            "wan0_ip": gw_a.get("wan_ip_address", ""),
            "wan0_mask": gw_a.get("wan_subnet_mask", ""),
            "wan0_gw": gw_a.get("default_gw_ip", ""),
            "wan1_ip": gw_b.get("wan_ip_address", ""),
            "wan1_mask": gw_b.get("wan_subnet_mask", ""),
            "wan1_gw": gw_b.get("default_gw_ip", ""),
            "template_name": row.get("template_name", "") or ci.get("template_name", ""),
            "template_id": "",
            "wan_dns": ci.get("per_site_dns", "") or row.get("per_site_dns", ""),
            "private_dns": private_dns_ips,
            "dhcp_server_ip": ci.get("dhcp_server_ip", "") or row.get("dhcp_server_ip", ""),
            "zia_location_name": row.get("zia_location_name", "") or row.get("location_display_name", "") or site_name,
            "wan_interface_name": gw_a.get("wan_interface", "") or row.get("wan_interface_name", "ge5"),
            "wan1_interface_name": gw_b.get("wan_interface", ""),
            "post": "0",
            "appc_provision": "0",
        }
        return site_row, vlan_rows
    finally:
        if emit is not None:
            set_emit(None)


# ------------------------
# CLI
# ------------------------
def main():
    ap = argparse.ArgumentParser(description="Pull a site from ZTB into the database (or list templates/locations).")
    ap.add_argument("--site-name", help="Human site name from the UI (e.g. 'Utrecht-Branch')")
    ap.add_argument("--include-wan", action="store_true", help="Include WAN VLANs (default: excluded)")
    ap.add_argument("--include-ha", action="store_true", help="Include HA internal VLAN(s) (default: excluded)")
    ap.add_argument("--list-templates", action="store_true", help="List templates")
    ap.add_argument("--template-search", default="", help="Optional name filter for --list-templates")
    ap.add_argument("--list-locations", action="store_true", help="List ZIA locations")
    args = ap.parse_args()

    if args.list_locations:
        print_locations(list_remote_locations())
        return
    if args.list_templates:
        print_templates(list_remote_templates(args.template_search))
        return

    if not args.site_name:
        print_site_list(list_remote_sites())
        return

    try:
        site_row, vlan_rows = pull_site_data(
            args.site_name,
            include_wan=args.include_wan,
            include_ha=args.include_ha,
        )
    except ValueError as e:
        _log(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)

    # Persist to the database (preferred) and print a summary
    sys.path.insert(0, str(ROOT))
    from server import db
    site_id = db.upsert_site(site_row)
    db.replace_vlans(site_id, vlan_rows)
    _log(f"Saved site '{site_row['site_name']}' (id={site_id}) with {len(vlan_rows)} VLAN(s) to database.")


if __name__ == "__main__":
    main()