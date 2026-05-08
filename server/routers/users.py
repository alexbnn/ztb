from __future__ import annotations
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from .. import auth

router = APIRouter(prefix="/api", tags=["users"])


# ---------- session endpoints ----------

class LoginPayload(BaseModel):
    username: str
    password: str


@router.post("/session/login")
def login(payload: LoginPayload, response: Response):
    user = auth.get_user_by_username(payload.username.strip())
    if not user or not auth.verify_password(payload.password, user["password_hash"]):
        raise HTTPException(401, "Invalid credentials")
    token = auth.create_session(int(user["id"]))
    auth.set_session_cookie(response, token)
    return {
        "ok": True,
        "user": {"id": user["id"], "username": user["username"], "role": user["role"]},
    }


@router.post("/session/logout")
def logout(
    response: Response,
    ztb_session: Optional[str] = Cookie(default=None, alias=auth.SESSION_COOKIE),
):
    auth.delete_session(ztb_session or "")
    auth.clear_session_cookie(response)
    return {"ok": True}


@router.get("/session/me")
def me(
    ztb_session: Optional[str] = Cookie(default=None, alias=auth.SESSION_COOKIE),
):
    s = auth.lookup_session(ztb_session or "")
    if not s:
        return {"authenticated": False}
    perms = auth.list_user_permissions(int(s["user_id"]))
    return {
        "authenticated": True,
        "user": {"id": s["user_id"], "username": s["username"], "role": s["role"]},
        "allowed_sites": perms,
    }


# ---------- admin user management ----------

class CreateUserPayload(BaseModel):
    username: str
    password: str
    role: str = Field(default="user", pattern=r"^(admin|user)$")


class UpdateUserPayload(BaseModel):
    password: Optional[str] = None
    role: Optional[str] = Field(default=None, pattern=r"^(admin|user)$")


class PermissionsPayload(BaseModel):
    site_names: List[str]


@router.get("/users")
def list_all_users(_: Dict[str, Any] = Depends(auth.require_admin)):
    users = auth.list_users()
    out = []
    for u in users:
        out.append({**u, "allowed_sites": auth.list_user_permissions(int(u["id"]))})
    return {"users": out}


@router.post("/users")
def create_user_endpoint(
    payload: CreateUserPayload, _: Dict[str, Any] = Depends(auth.require_admin)
):
    if auth.get_user_by_username(payload.username.strip()):
        raise HTTPException(409, "username already exists")
    try:
        u = auth.create_user(payload.username.strip(), payload.password, payload.role)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {**u, "allowed_sites": []}


@router.patch("/users/{user_id}")
def update_user(
    user_id: int,
    payload: UpdateUserPayload,
    actor: Dict[str, Any] = Depends(auth.require_admin),
):
    target = auth.get_user(user_id)
    if not target:
        raise HTTPException(404, "user not found")
    if payload.password:
        auth.set_user_password(user_id, payload.password)
    if payload.role:
        # Don't let admin demote themselves and lock everyone out
        if int(actor["user_id"]) == user_id and payload.role != "admin":
            raise HTTPException(400, "cannot demote yourself")
        auth.set_user_role(user_id, payload.role)
    return auth.get_user(user_id)


@router.delete("/users/{user_id}")
def delete_user_endpoint(
    user_id: int, actor: Dict[str, Any] = Depends(auth.require_admin)
):
    if int(actor["user_id"]) == user_id:
        raise HTTPException(400, "cannot delete yourself")
    if not auth.delete_user(user_id):
        raise HTTPException(404, "user not found")
    return {"ok": True}


@router.get("/users/{user_id}/permissions")
def get_user_permissions(user_id: int, _: Dict[str, Any] = Depends(auth.require_admin)):
    if not auth.get_user(user_id):
        raise HTTPException(404, "user not found")
    return {"site_names": auth.list_user_permissions(user_id)}


@router.put("/users/{user_id}/permissions")
def put_user_permissions(
    user_id: int,
    payload: PermissionsPayload,
    _: Dict[str, Any] = Depends(auth.require_admin),
):
    if not auth.get_user(user_id):
        raise HTTPException(404, "user not found")
    n = auth.set_user_permissions(user_id, payload.site_names)
    return {"ok": True, "count": n}
