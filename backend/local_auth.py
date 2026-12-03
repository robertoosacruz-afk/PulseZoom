"""Self-hosted login (AUTH_MODE=local): e-mail + password with bcrypt and signed tokens, no external service."""

import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from core import db, new_id, now_iso

MIN_PASSWORD = 8
MAX_FAILS, LOCK_MINUTES = 5, 15
router = APIRouter(prefix="/api/auth/local")


def local_mode() -> bool:
    return os.environ.get("AUTH_MODE", "").lower() == "local"


def _secret() -> str:
    return os.environ["JWT_SECRET"]


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def issue_token(uid: str) -> str:
    exp = datetime.now(timezone.utc) + timedelta(days=30)
    return jwt.encode({"sub": uid, "exp": exp, "typ": "local"}, _secret(), algorithm="HS256")


def verify_local_token(token: str) -> dict:
    try:
        claims = jwt.decode(token, _secret(), algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Sessão expirada, entre novamente")
    if claims.get("typ") != "local":
        raise HTTPException(401, "Sessão inválida")
    return claims


class Credentials(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=200)
    password: str = Field(min_length=1, max_length=200)


class RegisterIn(Credentials):
    name: str = Field(min_length=1, max_length=120)


class PasswordIn(BaseModel):
    password: str = Field(max_length=200)


def check_strength(pw: str) -> None:
    if len(pw) < MIN_PASSWORD:
        raise HTTPException(400, f"A senha deve ter no mínimo {MIN_PASSWORD} caracteres")


def _ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "")


async def _guard(key: str) -> None:
    doc = await db.login_attempts.find_one({"_id": key})
    if doc and doc.get("count", 0) >= MAX_FAILS and doc.get("until", "") > now_iso():
        raise HTTPException(429, f"Muitas tentativas. Tente de novo em {LOCK_MINUTES} minutos.")


async def _fail(key: str) -> None:
    until = (datetime.now(timezone.utc) + timedelta(minutes=LOCK_MINUTES)).isoformat()
    doc = await db.login_attempts.find_one({"_id": key}) or {}
    count = 1 if doc.get("until", "") <= now_iso() else doc.get("count", 0) + 1
    await db.login_attempts.update_one({"_id": key}, {"$set": {"count": count, "until": until}}, upsert=True)


@router.post("/login")
async def login(body: Credentials, request: Request):
    if not local_mode():
        raise HTTPException(404)
    email = body.email.strip().lower()
    key = f"{_ip(request)}:{email}"
    await _guard(key)
    user = await db.users.find_one({"email": email, "password_hash": {"$exists": True}})
    if not user or not bcrypt.checkpw(body.password.encode(), user["password_hash"].encode()):
        await _fail(key)
        raise HTTPException(401, "E-mail ou senha incorretos")
    await db.login_attempts.update_one({"_id": key}, {"$set": {"count": 0}})
    return {"token": issue_token(user["clerk_id"])}


@router.post("/register")
async def register(body: RegisterIn):
    """New people start pending; an e-mail the admin pre-registered claims that record (already approved)."""
    if not local_mode():
        raise HTTPException(404)
    check_strength(body.password)
    email = body.email.strip().lower()
    if await db.users.find_one({"email": email, "password_hash": {"$exists": True}}):
        raise HTTPException(409, "Já existe uma conta com esse e-mail. Entre com a sua senha.")
    pw = hash_password(body.password)
    invited = await db.users.find_one({"email": email, "clerk_id": None})
    if invited:
        await db.users.update_one({"_id": invited["_id"]}, {"$set": {
            "password_hash": pw, "clerk_id": invited["_id"], "invited": False, "updated_at": now_iso()}})
        uid = invited["_id"]
    else:
        uid = "local-" + new_id()
        await db.users.insert_one({"_id": uid, "clerk_id": uid, "email": email, "name": body.name.strip(),
                                   "password_hash": pw, "role": "member", "status": "pending", "available": True,
                                   "invited": False, "presence": "online", "created_at": now_iso()})
    return {"token": issue_token(uid)}


async def seed_admin() -> None:
    """Creates the installer's admin only when missing; never overwrites a password changed later."""
    email = (os.environ.get("ADMIN_EMAIL", "").split(",")[0]).strip().lower()
    pw = os.environ.get("ADMIN_PASSWORD", "")
    if not (local_mode() and email and pw):
        return
    if await db.users.find_one({"email": email, "password_hash": {"$exists": True}}):
        return
    existing = await db.users.find_one({"email": email})
    patch = {"password_hash": hash_password(pw), "role": "admin", "status": "approved", "invited": False}
    if existing:
        await db.users.update_one({"_id": existing["_id"]}, {"$set": {**patch, "clerk_id": existing["_id"]}})
        return
    uid = "local-" + new_id()
    await db.users.insert_one({"_id": uid, "clerk_id": uid, "email": email, "name": "Administrador", "available": True,
                               "presence": "online", "created_at": now_iso(), **patch})
