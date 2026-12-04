"""Hosted side of self-hosted auto-updates: client servers fetch the newest installer package from here."""

import hashlib
import hmac
import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field

from core import db, now_iso
from local_auth import local_mode

RELEASE_DIR = Path(__file__).parent / "release"
router = APIRouter(prefix="/api/releases")


def _check(request: Request) -> None:
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    expected = (RELEASE_DIR / "token.sha256").read_text().strip() if (RELEASE_DIR / "token.sha256").exists() else ""
    if not (token and expected and hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), expected)):
        raise HTTPException(401, "unauthorized")


@router.get("/latest")
def latest(request: Request):
    _check(request)
    meta = RELEASE_DIR / "version.json"
    if not meta.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return json.loads(meta.read_text())


@router.get("/download")
def download(request: Request):
    _check(request)
    pkg = RELEASE_DIR / "pulsezoom-instalador.zip"
    if not pkg.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return FileResponse(pkg, media_type="application/zip", filename="pulsezoom-instalador.zip")


def _origin(request: Request) -> str:
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    return f"https://{host.split(',')[0].strip()}"


@router.get("/instalar", response_class=PlainTextResponse)
def bootstrap(request: Request):
    """Public one-line installer; it downloads the package only with a valid installation code."""
    script = RELEASE_DIR / "bootstrap.sh"
    if not script.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return PlainTextResponse(script.read_text().replace("__ORIGEM__", _origin(request)), media_type="text/x-shellscript")


def install_command(request: Request) -> str | None:
    code = RELEASE_DIR / "install-code.txt"
    if not code.exists():
        return None
    return f"curl -fsSL {_origin(request)}/api/releases/instalar | sudo bash -s {code.read_text().strip()}"


def _latest() -> dict:
    meta = RELEASE_DIR / "version.json"
    return json.loads(meta.read_text()) if meta.exists() else {}


class Checkin(BaseModel):
    install_id: str = Field(max_length=64)
    domain: str = Field("", max_length=200)
    brand: str = Field("", max_length=60)
    version: str | None = Field(None, max_length=40)
    updated_at: str | None = Field(None, max_length=40)
    users: int = 0


@router.post("/heartbeat")
async def heartbeat(body: Checkin, request: Request):
    """Daily check-in from each client server; answers with the notes of the version it runs."""
    _check(request)
    doc = body.model_dump()
    doc["last_seen"] = now_iso()
    await db.installs.update_one({"_id": body.install_id}, {"$set": doc, "$setOnInsert": {"first_seen": now_iso()}}, upsert=True)
    note = await db.release_notes.find_one({"_id": body.version or ""}) or {}
    return {"notes": note.get("text", ""), "latest": _latest().get("version")}


class NoteIn(BaseModel):
    text: str = Field(max_length=5000)


def admin_router(admin_dep) -> APIRouter:
    """The seller's panel on the hosted app: versions, notes and who runs what."""
    r = APIRouter(prefix="/api/releases/admin", dependencies=[Depends(admin_dep)])

    def _hosted_only():
        if local_mode():
            raise HTTPException(404)

    @r.get("")
    async def overview(request: Request):
        _hosted_only()
        notes = [n async for n in db.release_notes.find({}).sort("_id", -1).limit(50)]
        installs = [i async for i in db.installs.find({}).sort("last_seen", -1)]
        return {"latest": _latest().get("version"), "install_command": install_command(request),
                "notes": [{"version": n["_id"], "text": n.get("text", ""), "updated_at": n.get("updated_at")} for n in notes],
                "installs": [{"id": i["_id"], **{k: i.get(k) for k in ("domain", "brand", "version", "updated_at", "users", "last_seen", "first_seen")}}
                             for i in installs]}

    @r.put("/notes/{version}")
    async def save_note(version: str, body: NoteIn):
        _hosted_only()
        await db.release_notes.update_one({"_id": version[:40]}, {"$set": {"text": body.text.strip(), "updated_at": now_iso()}}, upsert=True)
        return {"ok": True}

    return r
