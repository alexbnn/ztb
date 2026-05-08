from __future__ import annotations
import os
import pathlib

ROOT = pathlib.Path(os.environ.get("ZTB_ROOT", pathlib.Path(__file__).resolve().parent.parent))
ENV_PATH = ROOT / ".env"
SITES_CSV = ROOT / "sites.csv"
VLANS_DIR = ROOT / "vlans"
TEMPLATE_PATH = ROOT / "site_template.json.j2"
STATIC_DIR = ROOT / "webapp" / "dist"

VLANS_DIR.mkdir(exist_ok=True)

SECRET_KEYS = {
    "API_KEY",
    "BEARER",
    "ZPA_CLIENT_ID",
    "ZPA_CLIENT_SECRET",
    "ZPA_CUSTOMER_ID",
    "ZPA_BEARER",
}
