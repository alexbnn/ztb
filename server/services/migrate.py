from __future__ import annotations
import csv
import pathlib
from typing import List, Dict
from .. import db
from ..config import ROOT, SITES_CSV


def _split_dhcp_range(rng: str) -> tuple[str, str]:
    rng = (rng or "").strip()
    if "-" in rng:
        a, b = rng.split("-", 1)
        return a.strip(), b.strip()
    return "", ""


def _csv_rows(p: pathlib.Path) -> List[Dict[str, str]]:
    if not p.exists():
        return []
    with p.open(newline="", encoding="utf-8") as f:
        return [{k: (v or "") for k, v in r.items()} for r in csv.DictReader(f)]


MIGRATION_KEY = "csv_migrated_at"


def import_csvs_if_empty() -> int:
    """One-shot import of legacy sites.csv + vlans/*.csv into the database.

    Runs once, ever — guarded by a meta key so deleting all sites never re-imports.
    """
    if db.get_meta(MIGRATION_KEY):
        return 0

    # If the DB already has rows but no marker (e.g. earlier builds), set the
    # marker now so we don't import again later when the user clears the DB.
    if db.list_sites():
        db.set_meta(MIGRATION_KEY, "skipped:had_data")
        return 0

    rows = _csv_rows(SITES_CSV)
    if not rows:
        db.set_meta(MIGRATION_KEY, "skipped:no_csv")
        return 0

    imported = 0
    for r in rows:
        site_name = (r.get("site_name") or "").strip()
        if not site_name:
            continue

        site_id = db.upsert_site(r)
        imported += 1

        vlans_file = (r.get("vlans_file") or "").strip()
        if not vlans_file:
            continue

        # Resolve vlans file path: absolute, project-relative, or vlans/<name>
        candidates = [
            pathlib.Path(vlans_file),
            ROOT / vlans_file,
            ROOT / "vlans" / pathlib.Path(vlans_file).name,
        ]
        vlan_path = next((p for p in candidates if p.is_file()), None)
        if not vlan_path:
            continue

        vlan_rows = _csv_rows(vlan_path)
        # Some legacy CSVs use dhcp_range instead of dhcp_start/dhcp_end
        for vr in vlan_rows:
            if not vr.get("dhcp_start") and not vr.get("dhcp_end"):
                a, b = _split_dhcp_range(vr.get("dhcp_range", ""))
                if a or b:
                    vr["dhcp_start"], vr["dhcp_end"] = a, b
        db.replace_vlans(site_id, vlan_rows)

    import datetime as _dt
    db.set_meta(MIGRATION_KEY, _dt.datetime.now(_dt.timezone.utc).isoformat())
    return imported
