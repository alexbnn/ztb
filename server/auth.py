"""User authentication: bcrypt password hashing + session-cookie-based auth."""
from __future__ import annotations
import datetime as dt
import os
import secrets
from typing import Any, Dict, List, Optional

import bcrypt
from fastapi import Cookie, Depends, HTTPException, Response, status

from . import db

SESSION_COOKIE = "ztb_session"
SESSION_TTL_HOURS = 12

# ---------- password helpers ----------

def hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


# ---------- user CRUD ----------

def _row_to_user(row) -> Dict[str, Any]:
    return {"id": row["id"], "username": row["username"], "role": row["role"], "created_at": row["created_at"]}


def get_user_by_username(username: str) -> Optional[Dict[str, Any]]:
    with db.get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        return dict(row) if row else None


def get_user(user_id: int) -> Optional[Dict[str, Any]]:
    with db.get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _row_to_user(row) if row else None


def list_users() -> List[Dict[str, Any]]:
    with db.get_conn() as conn:
        rows = conn.execute("SELECT * FROM users ORDER BY id").fetchall()
        return [_row_to_user(r) for r in rows]


def create_user(username: str, password: str, role: str = "user") -> Dict[str, Any]:
    if role not in ("admin", "user"):
        raise ValueError("role must be 'admin' or 'user'")
    with db.get_conn() as conn:
        conn.execute(
            "INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)",
            (username, hash_password(password), role),
        )
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        return _row_to_user(row)


def delete_user(user_id: int) -> bool:
    with db.get_conn() as conn:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        return cur.rowcount > 0


def set_user_password(user_id: int, new_password: str) -> bool:
    with db.get_conn() as conn:
        cur = conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(new_password), user_id))
        return cur.rowcount > 0


def set_user_role(user_id: int, role: str) -> bool:
    if role not in ("admin", "user"):
        raise ValueError("role must be 'admin' or 'user'")
    with db.get_conn() as conn:
        cur = conn.execute("UPDATE users SET role = ? WHERE id = ?", (role, user_id))
        return cur.rowcount > 0


# ---------- sessions ----------

def _iso(d: dt.datetime) -> str:
    return d.replace(tzinfo=dt.timezone.utc).isoformat() if d.tzinfo is None else d.astimezone(dt.timezone.utc).isoformat()


def create_session(user_id: int, ttl_hours: int = SESSION_TTL_HOURS) -> str:
    token = secrets.token_urlsafe(32)
    expires_at = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=ttl_hours)).isoformat()
    with db.get_conn() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
            (token, user_id, expires_at),
        )
    return token


def lookup_session(token: str) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    with db.get_conn() as conn:
        row = conn.execute(
            "SELECT s.token, s.expires_at, u.id AS user_id, u.username, u.role "
            "FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token = ?",
            (token,),
        ).fetchone()
        if not row:
            return None
        try:
            exp = dt.datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00"))
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=dt.timezone.utc)
            if exp < dt.datetime.now(dt.timezone.utc):
                # expired
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                return None
        except Exception:
            return None
        return {"token": row["token"], "user_id": row["user_id"], "username": row["username"], "role": row["role"]}


def delete_session(token: str) -> None:
    if not token:
        return
    with db.get_conn() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))


def purge_expired_sessions() -> None:
    with db.get_conn() as conn:
        conn.execute(
            "DELETE FROM sessions WHERE expires_at < ?",
            (dt.datetime.now(dt.timezone.utc).isoformat(),),
        )


# ---------- permissions ----------

def list_user_permissions(user_id: int) -> List[str]:
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT site_name FROM user_site_permissions WHERE user_id = ? ORDER BY site_name",
            (user_id,),
        ).fetchall()
        return [r["site_name"] for r in rows]


def set_user_permissions(user_id: int, site_names: List[str]) -> int:
    cleaned = sorted({(n or "").strip() for n in site_names if (n or "").strip()})
    with db.get_conn() as conn:
        conn.execute("BEGIN")
        try:
            conn.execute("DELETE FROM user_site_permissions WHERE user_id = ?", (user_id,))
            for name in cleaned:
                conn.execute(
                    "INSERT INTO user_site_permissions (user_id, site_name) VALUES (?, ?)",
                    (user_id, name),
                )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
    return len(cleaned)


def can_user_clone(user_id: int, role: str, site_name: str) -> bool:
    if role == "admin":
        return True
    return site_name in set(list_user_permissions(user_id))


# ---------- bootstrap ----------

def bootstrap_admin() -> Optional[Dict[str, Any]]:
    """Create the initial admin user from env vars on first boot."""
    if list_users():
        return None
    username = os.environ.get("ZTB_ADMIN_USER", "admin").strip() or "admin"
    password = os.environ.get("ZTB_ADMIN_PASSWORD", "").strip()
    if not password:
        password = "admin"
        print("[auth] ⚠️  No ZTB_ADMIN_PASSWORD set — bootstrapped 'admin' / 'admin'. CHANGE IT.", flush=True)
    user = create_user(username, password, role="admin")
    print(f"[auth] Created bootstrap admin user '{username}'", flush=True)
    return user


# ---------- FastAPI dependencies ----------

def current_user(ztb_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE)) -> Dict[str, Any]:
    s = lookup_session(ztb_session or "")
    if not s:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return s


def current_user_optional(
    ztb_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE),
) -> Optional[Dict[str, Any]]:
    return lookup_session(ztb_session or "")


def require_admin(user: Dict[str, Any] = Depends(current_user)) -> Dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin only")
    return user


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        httponly=True,
        samesite="lax",
        secure=False,  # set true behind HTTPS reverse proxy in prod
        path="/",
        max_age=SESSION_TTL_HOURS * 3600,
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE, path="/")
