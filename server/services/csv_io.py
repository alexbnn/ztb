from __future__ import annotations
import csv
import pathlib
from typing import Dict, List
from ..config import SITES_CSV, VLANS_DIR


SITES_HEADERS = [
    "site_name", "gateway_name", "gateway_name_b",
    "city", "country",
    "wan0_ip", "wan0_mask", "wan0_gw",
    "wan1_ip", "wan1_mask", "wan1_gw",
    "template_name", "template_id",
    "wan_dns", "private_dns", "dhcp_server_ip",
    "dhcp_service_mode",
    "zia_location_name",
    "wan_interface_name", "wan1_interface_name",
    "vrrp_link_interface", "vrrp_track_extra", "vrrp_vrid",
    "vlans_file", "post", "appc_provision",
]

VLAN_HEADERS = [
    "name", "tag", "subnet", "default_gateway",
    "dhcp_start", "dhcp_end", "dhcp_service",
    "interface", "zone", "enabled", "share_over_vpn",
]


def read_sites() -> List[Dict[str, str]]:
    if not SITES_CSV.exists():
        return []
    with SITES_CSV.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        return [{k: (v or "") for k, v in row.items()} for row in reader]


def write_sites(rows: List[Dict[str, str]]) -> None:
    headers = list(SITES_HEADERS)
    for r in rows:
        for k in r.keys():
            if k not in headers:
                headers.append(k)
    with SITES_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=headers)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in headers})


def list_vlan_files() -> List[str]:
    return sorted(p.name for p in VLANS_DIR.glob("*.csv"))


def read_vlan_file(name: str) -> List[Dict[str, str]]:
    p = _safe_vlan_path(name)
    if not p.exists():
        return []
    with p.open(newline="", encoding="utf-8") as f:
        return [{k: (v or "") for k, v in row.items()} for row in csv.DictReader(f)]


def write_vlan_file(name: str, rows: List[Dict[str, str]]) -> None:
    p = _safe_vlan_path(name)
    headers = list(VLAN_HEADERS)
    for r in rows:
        for k in r.keys():
            if k not in headers:
                headers.append(k)
    with p.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=headers)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in headers})


def _safe_vlan_path(name: str) -> pathlib.Path:
    base = pathlib.Path(name).name
    if not base.endswith(".csv"):
        base += ".csv"
    return VLANS_DIR / base
