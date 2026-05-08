from __future__ import annotations
import os
import pathlib
import sqlite3
import threading
from contextlib import contextmanager
from typing import Any, Dict, Iterator, List, Optional

from .config import ROOT

DB_PATH = pathlib.Path(os.environ.get("ZTB_DB_PATH", ROOT / "data" / "ztb.db"))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

_lock = threading.Lock()
_initialized = False

SCHEMA = """
CREATE TABLE IF NOT EXISTS sites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_name TEXT UNIQUE NOT NULL,
  template_name TEXT DEFAULT '',
  template_id TEXT DEFAULT '',
  gateway_name TEXT DEFAULT '',
  gateway_name_b TEXT DEFAULT '',
  city TEXT DEFAULT '',
  country TEXT DEFAULT '',
  tz TEXT DEFAULT '',
  wan0_ip TEXT DEFAULT '',
  wan0_mask TEXT DEFAULT '',
  wan0_gw TEXT DEFAULT '',
  wan1_ip TEXT DEFAULT '',
  wan1_mask TEXT DEFAULT '',
  wan1_gw TEXT DEFAULT '',
  wan_dns TEXT DEFAULT '',
  private_dns TEXT DEFAULT '',
  dhcp_server_ip TEXT DEFAULT '',
  dhcp_service_mode TEXT DEFAULT '',
  zia_location_name TEXT DEFAULT '',
  wan_interface_name TEXT DEFAULT '',
  wan1_interface_name TEXT DEFAULT '',
  vrrp_link_interface TEXT DEFAULT '',
  vrrp_track_extra TEXT DEFAULT '',
  vrrp_vrid TEXT DEFAULT '',
  post INTEGER NOT NULL DEFAULT 0,
  appc_provision INTEGER NOT NULL DEFAULT 0,
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS vlans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  tag TEXT DEFAULT '',
  subnet TEXT DEFAULT '',
  default_gateway TEXT DEFAULT '',
  dhcp_start TEXT DEFAULT '',
  dhcp_end TEXT DEFAULT '',
  dhcp_service TEXT DEFAULT 'inherit',
  interface TEXT DEFAULT '',
  zone TEXT DEFAULT 'LAN Zone',
  enabled INTEGER NOT NULL DEFAULT 1,
  share_over_vpn INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_vlans_site_id ON vlans(site_id, position);

CREATE TRIGGER IF NOT EXISTS sites_updated_at AFTER UPDATE ON sites
BEGIN
  UPDATE sites SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
END;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS user_site_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  site_name TEXT NOT NULL,
  PRIMARY KEY (user_id, site_name)
);
"""

SITE_COLUMNS = [
    "site_name", "template_name", "template_id",
    "gateway_name", "gateway_name_b",
    "city", "country", "tz",
    "wan0_ip", "wan0_mask", "wan0_gw",
    "wan1_ip", "wan1_mask", "wan1_gw",
    "wan_dns", "private_dns", "dhcp_server_ip", "dhcp_service_mode",
    "zia_location_name",
    "wan_interface_name", "wan1_interface_name",
    "vrrp_link_interface", "vrrp_track_extra", "vrrp_vrid",
    "post", "appc_provision",
]

VLAN_COLUMNS = [
    "name", "tag", "subnet", "default_gateway",
    "dhcp_start", "dhcp_end", "dhcp_service",
    "interface", "zone", "enabled", "share_over_vpn",
]


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), isolation_level=None, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db() -> None:
    global _initialized
    with _lock:
        if _initialized:
            return
        with _connect() as conn:
            conn.executescript(SCHEMA)
            _apply_column_migrations(conn)
        _initialized = True


def _apply_column_migrations(conn: sqlite3.Connection) -> None:
    """Add new columns to existing tables (SQLite CREATE TABLE IF NOT EXISTS only creates the table, not new columns)."""
    existing = {row["name"] for row in conn.execute("PRAGMA table_info(sites)").fetchall()}
    if "tz" not in existing:
        conn.execute("ALTER TABLE sites ADD COLUMN tz TEXT NOT NULL DEFAULT ''")
    if "owner_user_id" not in existing:
        conn.execute("ALTER TABLE sites ADD COLUMN owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL")


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    init_db()
    conn = _connect()
    try:
        yield conn
    finally:
        conn.close()


def _bool(v: Any) -> int:
    if isinstance(v, bool):
        return 1 if v else 0
    if isinstance(v, (int, float)):
        return 1 if v else 0
    s = str(v or "").strip().lower()
    return 1 if s in ("1", "true", "yes", "y", "on") else 0


def _row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {k: row[k] for k in row.keys()}


# ---------- Sites ----------

def list_sites(owner_user_id: Optional[int] = None) -> List[Dict[str, Any]]:
    """If owner_user_id is None, return all sites (admin view). Otherwise filter."""
    with get_conn() as conn:
        if owner_user_id is None:
            rows = conn.execute("SELECT * FROM sites ORDER BY id").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM sites WHERE owner_user_id = ? ORDER BY id",
                (owner_user_id,),
            ).fetchall()
        return [_row_to_dict(r) for r in rows]


def get_site(site_id: int) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
        return _row_to_dict(row) if row else None


def get_site_by_name(name: str) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sites WHERE site_name = ?", (name,)).fetchone()
        return _row_to_dict(row) if row else None


def upsert_site(data: Dict[str, Any], owner_user_id: Optional[int] = None) -> int:
    """Insert or update by site_name. Returns the row id.

    If `owner_user_id` is provided, sets it on insert. On update, the existing
    owner is preserved (not changed by upsert).
    """
    name = (data.get("site_name") or "").strip()
    if not name:
        raise ValueError("site_name is required")

    cleaned: Dict[str, Any] = {}
    for col in SITE_COLUMNS:
        v = data.get(col, "")
        if col in ("post", "appc_provision"):
            cleaned[col] = _bool(v)
        else:
            cleaned[col] = "" if v is None else str(v)
    cleaned["site_name"] = name

    insert_cols = list(cleaned.keys())
    insert_vals = [cleaned[c] for c in insert_cols]
    if owner_user_id is not None:
        insert_cols.append("owner_user_id")
        insert_vals.append(int(owner_user_id))

    placeholders = ", ".join(["?"] * len(insert_cols))
    update_set = ", ".join(f"{c}=excluded.{c}" for c in insert_cols if c not in ("site_name", "owner_user_id"))

    sql = (
        f"INSERT INTO sites ({', '.join(insert_cols)}) VALUES ({placeholders}) "
        f"ON CONFLICT(site_name) DO UPDATE SET {update_set}"
    )
    with get_conn() as conn:
        conn.execute(sql, insert_vals)
        row = conn.execute("SELECT id FROM sites WHERE site_name = ?", (name,)).fetchone()
        return int(row["id"])


def get_site_owner(site_id: int) -> Optional[int]:
    with get_conn() as conn:
        row = conn.execute("SELECT owner_user_id FROM sites WHERE id = ?", (site_id,)).fetchone()
        if not row:
            return None
        return int(row["owner_user_id"]) if row["owner_user_id"] is not None else None


def update_site(site_id: int, data: Dict[str, Any]) -> bool:
    fields: Dict[str, Any] = {}
    for col in SITE_COLUMNS:
        if col not in data:
            continue
        v = data[col]
        if col in ("post", "appc_provision"):
            fields[col] = _bool(v)
        else:
            fields[col] = "" if v is None else str(v)
    if not fields:
        return False
    set_clause = ", ".join(f"{c} = ?" for c in fields)
    with get_conn() as conn:
        cur = conn.execute(
            f"UPDATE sites SET {set_clause} WHERE id = ?",
            [*fields.values(), site_id],
        )
        return cur.rowcount > 0


def delete_site(site_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM sites WHERE id = ?", (site_id,))
        return cur.rowcount > 0


def sites_for_deploy(owner_user_id: Optional[int] = None) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        if owner_user_id is None:
            rows = conn.execute("SELECT * FROM sites WHERE post = 1 ORDER BY id").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM sites WHERE post = 1 AND owner_user_id = ? ORDER BY id",
                (owner_user_id,),
            ).fetchall()
        return [_row_to_dict(r) for r in rows]


# ---------- VLANs ----------

def list_vlans(site_id: int) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM vlans WHERE site_id = ? ORDER BY position, id",
            (site_id,),
        ).fetchall()
        return [_row_to_dict(r) for r in rows]


def replace_vlans(site_id: int, items: List[Dict[str, Any]]) -> int:
    with get_conn() as conn:
        conn.execute("BEGIN")
        try:
            conn.execute("DELETE FROM vlans WHERE site_id = ?", (site_id,))
            for i, v in enumerate(items):
                cleaned = {"position": i}
                for col in VLAN_COLUMNS:
                    val = v.get(col, "")
                    if col in ("enabled", "share_over_vpn"):
                        cleaned[col] = _bool(val)
                    else:
                        cleaned[col] = "" if val is None else str(val)
                cols = ["site_id", "position", *VLAN_COLUMNS]
                placeholders = ", ".join(["?"] * len(cols))
                conn.execute(
                    f"INSERT INTO vlans ({', '.join(cols)}) VALUES ({placeholders})",
                    [site_id, cleaned["position"], *(cleaned[c] for c in VLAN_COLUMNS)],
                )
            conn.execute("COMMIT")
            return len(items)
        except Exception:
            conn.execute("ROLLBACK")
            raise


def vlans_for_site_name(name: str) -> List[Dict[str, Any]]:
    site = get_site_by_name(name)
    return list_vlans(int(site["id"])) if site else []


# ---------- Meta (key-value, used for migration markers) ----------

def get_meta(key: str) -> Optional[str]:
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else None


def set_meta(key: str, value: str) -> None:
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
