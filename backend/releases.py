"""Hosted side of self-hosted installs: per-client installation codes, package download, VPS checks and check-ins."""

import hashlib
import hmac
import json
import os
import secrets
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field

from core import db, new_id, now_iso
from edition import hosted_features
from vps_check import VpsReport, evaluate
from domain_check import as_text as domain_text, check_domain

RELEASE_DIR = Path(os.environ.get("RELEASE_DIR") or Path(__file__).parent / "release")
ALERT_HOOK = None  # set by server: WhatsApp to the seller's alert number
router = APIRouter(prefix="/api/releases")
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TZ = ZoneInfo("America/Sao_Paulo")


def today() -> str:
    return datetime.now(TZ).date().isoformat()


def expired(code: dict) -> bool:
    """A code is valid through the whole expiry day (São Paulo time)."""
    return bool(code.get("expires_at")) and code["expires_at"] < today()


def _token(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    return auth[7:].strip() if auth.lower().startswith("bearer ") else ""


async def _auth(request: Request) -> dict | None:
    """Returns the client's code record; None for the legacy shared token (installs made before per-client codes)."""
    token = _token(request)
    if not token:
        raise HTTPException(401, "unauthorized")
    code = await db.install_codes.find_one({"code": token})
    if code:
        if not code.get("active", True):
            raise HTTPException(403, "Código de instalação desativado")
        if expired(code):
            raise HTTPException(403, "Código de instalação vencido")
        await db.install_codes.update_one({"_id": code["_id"]}, {"$set": {"last_used_at": now_iso()}})
        return code
    legacy = RELEASE_DIR / "token.sha256"
    if legacy.exists() and hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), legacy.read_text().strip()):
        return None
    raise HTTPException(401, "Código de instalação inválido")


def _latest() -> dict:
    meta = RELEASE_DIR / "version.json"
    return json.loads(meta.read_text()) if meta.exists() else {}


def releases_origin(request: Request) -> str:
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    return f"https://{host.split(',')[0].strip()}"


def _script(request: Request, name: str) -> PlainTextResponse:
    f = RELEASE_DIR / name
    if not f.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return PlainTextResponse(f.read_text().replace("__ORIGEM__", releases_origin(request)), media_type="text/x-shellscript")


@router.get("/latest")
async def latest(request: Request):
    await _auth(request)
    if not _latest():
        raise HTTPException(404, "Nenhuma versão publicada")
    return _latest()


@router.get("/download")
async def download(request: Request):
    await _auth(request)
    pkg = RELEASE_DIR / "pulsezoom-instalador.zip"
    if not pkg.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return FileResponse(pkg, media_type="application/zip", filename="pulsezoom-instalador.zip")


@router.get("/instalar", response_class=PlainTextResponse)
def bootstrap(request: Request):
    """Public one-line installer; it downloads the package only with a valid installation code."""
    return _script(request, "bootstrap.sh")


@router.get("/verificar", response_class=PlainTextResponse)
def verify_script(request: Request):
    """Public one-line VPS check; the result shows up in the seller's panel."""
    return _script(request, "verificar.sh")


ICONS = {"ok": "[OK]   ", "warn": "[ATENÇÃO]", "fail": "[FALHA]"}
VERDICT = {"ok": "APROVADO: o servidor atende a todos os requisitos.",
           "warn": "APROVADO COM AVISOS: dá para instalar, veja os pontos de atenção.",
           "fail": "REPROVADO: corrija os itens com FALHA antes de instalar."}


def _as_text(result: dict) -> str:
    lines = ["", "Resultado da verificação do servidor:", ""]
    for c in result["checks"]:
        lines.append(f"{ICONS[c['status']]} {c['label']}: {c['value']}" + (f"  ({c['tip']})" if c["tip"] else ""))
    return "\n".join(lines + ["", VERDICT[result["overall"]], "O resultado também aparece no painel do vendedor.", ""])


@router.post("/precheck")
async def precheck(body: VpsReport, request: Request, text: bool = False):
    code = await _auth(request)
    result = {**evaluate(body), "at": now_iso(), "source": body.source, "ip": body.ip}
    if code:
        await db.install_codes.update_one({"_id": code["_id"]}, {"$set": {"precheck": result}})
    if text:
        return PlainTextResponse(VERDICT[result["overall"]].split(":")[0] + "\n" + _as_text(result))
    return result


class StageIn(BaseModel):
    stage: str = Field(max_length=120)
    status: str = Field(pattern="^(running|failed|done)$")
    domain: str = Field("", max_length=200)
    detail: str = Field("", max_length=4000)  # last log lines when a step fails


@router.post("/report")
async def report(body: StageIn, request: Request):
    """Installer progress, so the seller sees where an installation stopped."""
    code = await _auth(request)
    if code:
        step = {**body.model_dump(), "at": now_iso()}
        if body.stage == "Instalação iniciada":  # a new attempt starts a fresh timeline
            await db.install_codes.update_one({"_id": code["_id"]}, {"$set": {"install_status": step, "install_log": [step]}})
        else:
            await db.install_codes.update_one({"_id": code["_id"]}, {"$set": {"install_status": step}, "$push": {"install_log": {"$each": [step], "$slice": -40}}})
        if body.status == "failed" and ALERT_HOOK:
            tail = "\n".join(body.detail.strip().splitlines()[-12:])[-1500:]
            await ALERT_HOOK(f"🚨 *Instalação falhou*\n\n*{code['name']}*{' · ' + body.domain if body.domain else ''}\nEtapa: {body.stage}"
                             + (f"\n\n```{tail}```" if tail else "") + "\n\nNo painel (Versões e clientes) dá para mandar a VPS tentar de novo.")
    return {"ok": True}


class DomainIn(BaseModel):
    domain: str = Field(max_length=200)
    ip: str = Field("", max_length=45)


@router.post("/domain-check")
async def domain_check(body: DomainIn, request: Request, text: bool = False):
    """Run by the installer before the long steps: does the domain already point to this VPS?"""
    code = await _auth(request)
    result = {**await check_domain(body.domain, body.ip), "at": now_iso(), "source": "instalador"}
    if code:
        await db.install_codes.update_one({"_id": code["_id"]}, {"$set": {"domain_check": result}})
    return PlainTextResponse(result["status"] + "\n" + domain_text(result)) if text else result


DOMAIN_RE = r"^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$"


class NewDomainIn(BaseModel):
    domain: str = Field(max_length=200)


class CommandResult(BaseModel):
    domain: str = Field("", max_length=200)
    action: str = Field("", max_length=20)
    id: str = Field("", max_length=40)
    ok: bool
    detail: str = Field("", max_length=4000)


def clean_domain(d: str) -> str:
    d = d.strip().lower().removeprefix("https://").removeprefix("http://").split("/")[0]
    return "".join(ch for ch in d if ch.isascii() and (ch.isalnum() or ch in ".-")).strip(".-")


@router.get("/command")
async def vps_command(request: Request):
    """Polled every few minutes by the client's VPS: a domain change asked in the panel, if any."""
    code = await _auth(request)
    ch = (code or {}).get("domain_change") or {}
    if ch.get("status") in ("pending", "applying"):
        return {"domain": ch["domain"]}
    cmd = (code or {}).get("command") or {}
    if cmd.get("status") == "pending":  # delivered once: the VPS reports back when it is done
        await db.install_codes.update_one({"_id": code["_id"], "command.id": cmd["id"]}, {"$set": {"command.status": "applying", "command.started_at": now_iso()}})
        return {"action": cmd["action"], "id": cmd["id"]}
    return {}


@router.post("/command-result")
async def vps_command_result(body: CommandResult, request: Request):
    code = await _auth(request)
    if code and body.action:
        await db.install_codes.update_one({"_id": code["_id"], "command.id": body.id}, {"$set": {
            "command.status": "done" if body.ok else "failed", "command.finished_at": now_iso(), "command.detail": body.detail}})
        return {"ok": True}
    if not code or ((code.get("domain_change") or {}).get("domain") != body.domain):
        return {"ok": True}
    st = "done" if body.ok else "failed"
    patch = {"domain_change.status": st, "domain_change.finished_at": now_iso(), "domain_change.detail": body.detail}
    if body.ok:
        patch["domain"] = body.domain
    await db.install_codes.update_one({"_id": code["_id"]}, {"$set": patch})
    return {"ok": True}


class Checkin(BaseModel):
    install_id: str = Field(max_length=64)
    domain: str = Field("", max_length=200)
    brand: str = Field("", max_length=60)
    version: str | None = Field(None, max_length=40)
    updated_at: str | None = Field(None, max_length=40)
    users: int = 0


@router.post("/heartbeat")
async def heartbeat(body: Checkin, request: Request):
    """Check-in from each client server; answers with the notes of the version it runs."""
    code = await _auth(request)
    doc = {**body.model_dump(), "last_seen": now_iso()}
    if code:
        doc["code_id"] = code["_id"]
        await db.install_codes.update_one({"_id": code["_id"]}, {"$set": {"install_id": body.install_id, "domain": body.domain}})
    await db.installs.update_one({"_id": body.install_id}, {"$set": doc, "$setOnInsert": {"first_seen": now_iso()}}, upsert=True)
    note = await db.release_notes.find_one({"_id": body.version or ""}) or {}
    return {"notes": note.get("text", ""), "latest": _latest().get("version"), "full": bool((code or {}).get("full"))}


class NoteIn(BaseModel):
    text: str = Field(max_length=5000)


DATE = r"^\d{4}-\d{2}-\d{2}$"


class CodeIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    expires_at: str | None = Field(None, pattern=DATE)
    phone: str = Field("", max_length=30)


class CodeEdit(BaseModel):
    active: bool | None = None
    full: bool | None = None
    expires_at: str | None = Field(None, pattern=f"({DATE[1:-1]})?")
    phone: str | None = Field(None, max_length=30)


def _new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(16))
    return "PZ-" + "-".join(raw[i:i + 4] for i in range(0, 16, 4))


def _code_out(c: dict, origin: str) -> dict:
    return {"id": c["_id"], "name": c["name"], "code": c["code"], "active": c.get("active", True),
            "expires_at": c.get("expires_at"), "expired": expired(c), "phone": c.get("phone", ""), "sent_at": c.get("sent_at"),
            "created_at": c.get("created_at"), "last_used_at": c.get("last_used_at"), "install_id": c.get("install_id"),
            "domain": c.get("domain"), "precheck": c.get("precheck"), "install_status": c.get("install_status"),
            "install_log": c.get("install_log", []), "domain_check": c.get("domain_check"), "domain_change": c.get("domain_change"),
            "full": bool(c.get("full")), "command": c.get("command"),
            "install_command": f"curl -fsSL {origin}/api/releases/instalar | sudo bash -s {c['code']}",
            "check_command": f"curl -fsSL {origin}/api/releases/verificar | sudo bash -s {c['code']}"}


def client_message(c: dict, origin: str) -> str:
    out = _code_out(c, origin)
    until = f"\nValidade do código: até {datetime.fromisoformat(c['expires_at']).strftime('%d/%m/%Y')}." if c.get("expires_at") else ""
    return (f"Olá, {c['name']}! Seguem os comandos para instalar o sistema de atendimento no seu servidor (VPS).\n\n"
            f"*1. Testar o servidor* (opcional, não instala nada):\n```{out['check_command']}```\n\n"
            f"*2. Instalar:*\n```{out['install_command']}```\n\n"
            "Entre no servidor como administrador, cole um comando por vez e aperte Enter. "
            f"Seu código de instalação: {c['code']}{until}")


STALE_HOURS = 48


class ActionIn(BaseModel):
    action: str = Field(pattern="^(reinstall|restart|update)$")


class ResellerSettings(BaseModel):
    alert_phone: str = Field("", max_length=30)


def admin_router(admin_dep) -> APIRouter:
    """The seller's panel on the hosted app: client codes, versions, notes and who runs what."""
    r = APIRouter(prefix="/api/releases/admin", dependencies=[Depends(admin_dep)])

    def _hosted_only():
        if not hosted_features():
            raise HTTPException(404)

    @r.get("")
    async def overview(request: Request):
        _hosted_only()
        notes = [n async for n in db.release_notes.find({}).sort("_id", -1).limit(50)]
        installs = [i async for i in db.installs.find({}).sort("last_seen", -1)]
        codes = [c async for c in db.install_codes.find({}).sort("created_at", -1)]
        names = {c["_id"]: c["name"] for c in codes}
        return {"latest": _latest().get("version"),
                "codes": [_code_out(c, releases_origin(request)) for c in codes],
                "notes": [{"version": n["_id"], "text": n.get("text", ""), "updated_at": n.get("updated_at")} for n in notes],
                "installs": [{"id": i["_id"], "client": names.get(i.get("code_id")),
                              **{k: i.get(k) for k in ("domain", "brand", "version", "updated_at", "users", "last_seen", "first_seen")}}
                             for i in installs]}

    @r.post("/codes/{code_id}/domain-check")
    async def admin_domain_check(code_id: str, body: DomainIn):
        _hosted_only()
        if not await db.install_codes.find_one({"_id": code_id}, {"_id": 1}):
            raise HTTPException(404, "Código não encontrado")
        result = {**await check_domain(body.domain, body.ip), "at": now_iso(), "source": "painel"}
        await db.install_codes.update_one({"_id": code_id}, {"$set": {"domain_check": result}})
        return result

    @r.post("/codes/{code_id}/change-domain")
    async def change_domain(code_id: str, body: NewDomainIn):
        """Queued for the VPS: it applies the new domain on its next check (about 5 minutes) and reports back."""
        _hosted_only()
        import re
        d = clean_domain(body.domain)
        if not re.match(DOMAIN_RE, d):
            raise HTTPException(400, "Domínio inválido. Digite só o endereço, ex.: atendimento.suaempresa.com.br")
        ch = {"domain": d, "status": "pending", "requested_at": now_iso()}
        if not (await db.install_codes.update_one({"_id": code_id}, {"$set": {"domain_change": ch}})).matched_count:
            raise HTTPException(404, "Código não encontrado")
        return ch

    @r.post("/codes/{code_id}/action")
    async def vps_action(code_id: str, body: ActionIn):
        """Restart or re-run the installation on the client's VPS: picked up on its next 5-minute check."""
        _hosted_only()
        cmd = {"id": new_id(), "action": body.action, "status": "pending", "requested_at": now_iso()}
        if not (await db.install_codes.update_one({"_id": code_id}, {"$set": {"command": cmd}})).matched_count:
            raise HTTPException(404, "Código não encontrado")
        return cmd

    @r.post("/codes")
    async def create_code(body: CodeIn, request: Request):
        _hosted_only()
        doc = {"_id": new_id(), "name": body.name.strip(), "code": _new_code(), "active": True, "created_at": now_iso(),
               "expires_at": body.expires_at, "phone": body.phone.strip()}
        await db.install_codes.insert_one(doc)
        return _code_out(doc, releases_origin(request))

    @r.patch("/codes/{code_id}")
    async def edit_code(code_id: str, body: CodeEdit):
        _hosted_only()
        patch = {k: v for k, v in body.model_dump().items() if v is not None}
        if patch.get("expires_at") == "":
            patch["expires_at"] = None
        res = await db.install_codes.update_one({"_id": code_id}, {"$set": {**patch, "updated_at": now_iso()}})
        if not res.matched_count:
            raise HTTPException(404, "Código não encontrado")
        return {"ok": True}

    @r.get("/settings")
    async def get_settings():
        _hosted_only()
        doc = await db.settings.find_one({"_id": "reseller"}) or {}
        return {"alert_phone": doc.get("alert_phone", "")}

    @r.put("/settings")
    async def put_settings(body: ResellerSettings):
        _hosted_only()
        await db.settings.update_one({"_id": "reseller"}, {"$set": {"alert_phone": body.alert_phone.strip()}}, upsert=True)
        return {"alert_phone": body.alert_phone.strip()}

    @r.put("/notes/{version}")
    async def save_note(version: str, body: NoteIn):
        _hosted_only()
        await db.release_notes.update_one({"_id": version[:40]}, {"$set": {"text": body.text.strip(), "updated_at": now_iso()}}, upsert=True)
        return {"ok": True}

    return r
