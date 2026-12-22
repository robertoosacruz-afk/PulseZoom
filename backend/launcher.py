"""Launcher Box: painel da tela inicial das TV Boxes (apps, gavetas, links, banners, fundos, temas, layouts), planos,
clientes/dispositivos, créditos, revendas e sub-revendas (login próprio), notificações, cobranças (Mercado Pago/Asaas) e logs.
Os mesmos endpoints servem o dono (/api/launcher, login do Pulse Zoom) e as revendas (/api/launcher-r, token X-LB-Token);
cada revenda só vê os próprios dados e os das suas sub-revendas. A TV usa os endpoints públicos /api/launcher/{empresa}/..."""
import asyncio
import hashlib
import re
import logging
import secrets
import time
from datetime import date, datetime, timedelta, timezone
from typing import Literal, Optional

import bcrypt
import httpx
import jwt
from fastapi import APIRouter, Depends, Form, Header, HTTPException, Request, UploadFile, File
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core import CURRENT_COMPANY, db, new_id, now_iso, raw_db
from storage import open_stream, save_file

log = logging.getLogger("launcher")
PLAN_DAYS = {"annual": 365, "two_years": 730}
PLAN_LABEL = {"annual": "anual", "two_years": "2 anos"}
ROOT = "root"
ADMIN_DEFAULTS = {"limits": {"layouts": 50, "apps": 50}, "prices": {"annual": 0, "two_years": 0}, "credit_days": 365, "branding_until": "", "trial_enabled": True, "trial_hours": 24, "buy_enabled": False, "buy_asaas": False,
                  "launcher": {"apk_file_id": None, "version": "", "version_code": 0, "notes": "", "updated_at": None},
                  "download": {"url": "", "downloader_code": "", "default_password_hint": ""}, "tutorials": [], "terms": "", "keymap": []}
SETTINGS_DEFAULTS = {"profile": {"store": "", "phone": "", "email": "", "pix": "", "pix_type": "", "hours": "", "city": ""},
                     "billing": {"mp_on": False, "asaas_on": False, "mp_token": "", "mp_public": "", "asaas_key": "", "tv_mode": "auto"},
                     "notices": {"charge24": True, "paid": True, "new_reseller": True, "credits": True, "admin_phone": ""},
                     "branding": {"name": "", "logo_file_id": None, "color": "#10B981"}}


def _norm(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def _out(d: dict) -> dict:
    return {**{k: v for k, v in d.items() if k not in ("_id", "pw_hash", "client_pw_hash", "company_id")}, "id": d["_id"]}


def _today() -> str:
    from gestao import today
    return today()


def _plus(start: str, days: int) -> str:
    return (date.fromisoformat(start[:10]) + timedelta(days=days)).isoformat()


def default_password(code: str) -> str:
    """7 digits from the first 3 characters of the device ID (what the owner looks up)."""
    h = hashlib.sha256(f"pulsebox:{_norm(code)[:3]}".encode()).hexdigest()
    return str(int(h, 16))[-7:]


def _ip(request) -> str:
    xff = [x.strip() for x in (request.headers.get("x-forwarded-for") or "").split(",") if x.strip()]
    return xff[-1] if xff else (request.client.host if request.client else "")  # right-most: added by our ingress, not by the client


def _int(v, default: int = 0) -> int:
    try:
        return int(v if v not in (None, "") else default)
    except (TypeError, ValueError):
        raise HTTPException(400, "Número inválido")


def pix_key(k: str, kind: str = "") -> str:
    """Pix keys as the banks expect: e-mail and random keys as typed, CPF/CNPJ digits only, phone as +55..."""
    k = (k or "").strip()
    if kind in ("email", "random"):
        return k
    if kind in ("cpf", "cnpj"):
        return re.sub(r"\D", "", k)
    if kind == "phone":
        d = re.sub(r"\D", "", k)
        return "+" + d if d.startswith("55") and len(d) >= 12 else "+55" + d
    if "@" in k or re.fullmatch(r"[0-9a-fA-F-]{36}", k):
        return k
    digits = re.sub(r"\D", "", k)
    if k.startswith("+") or (len(digits) in (12, 13) and digits.startswith("55")):
        return "+" + digits
    if len(digits) == 14 or re.fullmatch(r"\d{3}\.?\d{3}\.?\d{3}-\d{2}", k):
        return digits  # CNPJ / formatted CPF
    if len(digits) == 10 or (len(digits) == 11 and digits[2] == "9"):
        return "+55" + digits  # DDD + phone
    return digits or k


def _ascii(v: str, n: int) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFKD", v or "") if ord(c) < 128).upper().strip()[:n]


def pix_payload(key: str, name: str, city: str, cents: int, txid: str, kind: str = "") -> str:
    """Static Pix "copia e cola" (BR Code / EMV) for the seller's own Pix key."""
    f = lambda i, v: f"{i}{len(v):02d}{v}"  # noqa: E731
    body = (f("00", "01") + f("26", f("00", "br.gov.bcb.pix") + f("01", pix_key(key, kind))) + f("52", "0000") + f("53", "986")
            + (f("54", f"{cents / 100:.2f}") if cents else "") + f("58", "BR") + f("59", _ascii(name, 25) or "RECEBEDOR")
            + f("60", _ascii(city, 15) or "BRASIL") + f("62", f("05", re.sub(r"[^A-Za-z0-9]", "", txid)[:25] or "***")) + "6304")
    crc = 0xFFFF
    for ch in body.encode():
        crc ^= ch << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else crc << 1
            crc &= 0xFFFF
    return body + f"{crc:04X}"


def asaas_url(key: str) -> str:
    return "https://api-sandbox.asaas.com/v3" if key.startswith("$aact_hmlg") else "https://api.asaas.com/v3"


def _mask(v: str) -> str:
    return f"{v[:6]}••••{v[-4:]}" if v and len(v) > 12 else ("••••" if v else "")


async def _secret() -> str:
    doc = await raw_db.settings.find_one({"_id": "lb_token_secret"})
    if not doc:
        doc = {"_id": "lb_token_secret", "v": secrets.token_urlsafe(48)}
        await raw_db.settings.update_one({"_id": doc["_id"]}, {"$setOnInsert": {"v": doc["v"]}}, upsert=True)
        doc = await raw_db.settings.find_one({"_id": "lb_token_secret"})
    return doc["v"]


# ---------------- models ----------------
class ItemIn(BaseModel):
    kind: Literal["app", "banner", "background", "link", "drawer", "bgpack"]
    name: str = Field(min_length=1, max_length=80)
    file_id: Optional[str] = None
    link: str = Field("", max_length=500)
    package: str = Field("", max_length=200)
    version: str = Field("", max_length=40)
    version_code: int = Field(0, ge=0)
    apk_file_id: Optional[str] = None
    source: Literal["apk", "manual", "package", ""] = ""
    active: bool = True
    uninstall_old: bool = False
    item_ids: list[str] = Field(default_factory=list, max_length=40)
    order: int = 0


class LayoutIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    logo_file_id: Optional[str] = None
    background_id: Optional[str] = None
    theme_id: Optional[str] = None
    logo_pos: Literal["left", "center", "right"] = "left"
    icon_size: Literal["sm", "md", "lg"] = "md"
    clock_size: Literal["sm", "md", "lg"] = "md"
    banner_pos: Literal["right", "top", "middle", "bottom", "hidden"] = "right"
    main_ids: list[str] = Field(default_factory=list, max_length=3)
    app_ids: list[str] = Field(default_factory=list, max_length=10)
    banner_ids: list[str] = Field(default_factory=list, max_length=20)
    release_ids: list[str] = Field(default_factory=list, max_length=13)
    required_ids: list[str] = Field(default_factory=list, max_length=13)
    message: str = Field("", max_length=300)


class ThemeIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    text: str = Field("#FFFFFF", max_length=9)
    card: str = Field("#1F2937", max_length=9)
    select: str = Field("#10B981", max_length=9)
    icon: str = Field("#FFFFFF", max_length=9)
    opacity: int = Field(80, ge=0, le=100)
    card_size: Literal["sm", "md", "lg"] = "md"
    extra_card: bool = False
    default: bool = False


class PlanIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    price_cents: int = Field(ge=0, le=10_000_000)
    days: int = Field(ge=1, le=3650)
    period: Literal["monthly", "bimonthly", "quarterly", "semiannual", "annual", "two_years", "three_years", "test"] = "monthly"
    charge_mode: Literal["add_current", "add_payment"] = "add_current"
    devices: int = Field(1, ge=1, le=20)


class DeviceIn(BaseModel):
    code: str = Field(min_length=3, max_length=40)
    name: str = Field("", max_length=80)
    whatsapp: str = Field("", max_length=30)
    cpf: str = Field("", max_length=20)
    layout_id: Optional[str] = None
    plan_id: Optional[str] = None
    expires_at: Optional[str] = Field(None, max_length=10)
    block_apps: bool = True
    wifi_lock: bool = False
    allow_datetime: bool = False
    notes: str = Field("", max_length=1000)
    client_password: str = Field("", max_length=80)
    gestao_client_id: Optional[str] = None


class NewDeviceIn(DeviceIn):
    credit: Literal["annual", "two_years"] = "annual"


class ResellerIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    username: str = Field(min_length=5, max_length=40, pattern=r"^[A-Za-z0-9._-]+$")
    password: str = Field(min_length=5, max_length=80)
    phone: str = Field("", max_length=30)
    annual: int = Field(0, ge=0, le=100000)
    two_years: int = Field(0, ge=0, le=100000)


class ResellerEdit(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    phone: Optional[str] = Field(None, max_length=30)
    password: Optional[str] = Field(None, min_length=5, max_length=80)
    blocked: Optional[bool] = None


class CreditsIn(BaseModel):
    plan: Literal["annual", "two_years"]
    qty: int = Field(ge=-100000, le=100000)
    provider: Literal["mp", "asaas"] = "mp"
    cpf: str = Field("", max_length=20)


class NotifyIn(BaseModel):
    subject: str = Field(min_length=1, max_length=120)
    text: str = Field("", max_length=2000)
    file_id: Optional[str] = None
    media: Literal["", "image", "video"] = ""
    target: Literal["device", "layout", "all"] = "all"
    target_id: Optional[str] = None


class LoginIn(BaseModel):
    company: str = Field(min_length=1, max_length=80)
    username: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=80)


class PwLookupIn(BaseModel):
    prefix: str = Field(min_length=3, max_length=3)
    a: int
    b: int
    answer: int
    token: str = Field(max_length=200)


# ---------------- helpers ----------------
async def _log(a: dict | None, action: str, detail: str, kind: str = "general", owner: str | None = None, **extra) -> None:
    await db.lb_logs.insert_one({"_id": new_id(), "at": now_iso(), "by": (a or {}).get("name") or "Sistema", "owner": owner or (a or {}).get("id") or ROOT,
                                 "action": action, "detail": detail, "kind": kind, **extra})


async def admin_cfg() -> dict:
    d = await db.lb_admin.find_one({"_id": "cfg"}) or {}
    return {**ADMIN_DEFAULTS, **{k: v for k, v in d.items() if k in ADMIN_DEFAULTS}}


async def owner_settings(owner: str) -> dict:
    d = await db.lb_settings.find_one({"_id": f"s_{owner}"}) or {}
    return {k: {**v, **(d.get(k) or {})} for k, v in SETTINGS_DEFAULTS.items()}


async def scope(a: dict) -> list[str] | None:
    """None = everything (the panel owner); a reseller sees itself and every sub-reseller below it."""
    if a["kind"] == ROOT:
        return None
    out, frontier = [a["id"]], [a["id"]]
    while frontier:
        frontier = [r["_id"] async for r in db.lb_resellers.find({"parent": {"$in": frontier}}, {"_id": 1})]
        out += frontier
    return out


async def _q(a: dict, extra: dict | None = None) -> dict:
    s = await scope(a)
    q = dict(extra or {})
    if s is not None:
        q["owner"] = {"$in": s}
    return q


async def _own(col, a: dict, oid: str) -> dict:
    d = await col.find_one(await _q(a, {"_id": oid}))
    if not d:
        raise HTTPException(404, "Não encontrado")
    return d


async def balance(owner: str) -> dict:
    if owner == ROOT:
        w = await db.lb_wallet.find_one({"_id": "wallet"}) or {}
    else:
        w = await db.lb_resellers.find_one({"_id": owner}) or {}
    return {"annual": w.get("annual", 0), "two_years": w.get("two_years", 0), "credits_until": w.get("credits_until")}


async def spend(owner: str, plan: str, n: int = 1) -> None:
    if owner == ROOT:
        ok = (await db.lb_wallet.update_one({"_id": "wallet", plan: {"$gte": n}}, {"$inc": {plan: -n}})).modified_count
    else:
        rv = await db.lb_resellers.find_one({"_id": owner}, {"credits_until": 1})
        if rv and rv.get("credits_until") and rv["credits_until"] < _today():
            raise HTTPException(400, "Seus créditos venceram. Peça uma nova recarga.")
        ok = (await db.lb_resellers.update_one({"_id": owner, plan: {"$gte": n}}, {"$inc": {plan: -n}})).modified_count
    if not ok:
        raise HTTPException(400, f"Sem créditos {PLAN_LABEL[plan]} suficientes")


async def give(owner: str, plan: str, n: int) -> None:
    if owner == ROOT:
        await db.lb_wallet.update_one({"_id": "wallet"}, {"$inc": {plan: n}}, upsert=True)
    else:
        days = (await admin_cfg())["credit_days"]
        await db.lb_resellers.update_one({"_id": owner}, {"$inc": {plan: n}, "$set": {"credits_until": _plus(_today(), days)}})


async def device_state(d: dict) -> str:
    """active | expired | blocked | inactive."""
    if d.get("blocked"):
        return "blocked"
    if not d.get("expires_at"):
        return "inactive"
    if d.get("keep_unlocked"):
        return "active"
    if d.get("trial") and d.get("trial_until") and d["trial_until"] < now_iso():
        return "expired"
    lic = d.get("license_until")
    if d["expires_at"] < _today() or (lic and lic < _today()):
        return "expired"
    if d.get("gestao_client_id"):
        from gestao import today
        if await db.gestao_receivables.find_one({"plan_client_id": d["gestao_client_id"], "status": "open", "due_date": {"$lt": today()}}, {"_id": 1}):
            return "expired"
    return "active"


async def whatsapp(phone: str, name: str, text: str) -> None:
    """Sent from this company's own WhatsApp (the connection already used by the Pulse Zoom)."""
    if not phone:
        return
    lid = new_id()
    await db.lb_wa_log.insert_one({"_id": lid, "to": phone, "name": name, "text": text[:500], "status": "sending", "at": now_iso()})
    try:
        import server
        admin = await db.users.find_one({"role": "admin", "status": {"$nin": ["pending", "blocked"]}})
        if not admin:
            return
        chat = await server._open_chat(server.intl_digits(phone), name or phone, admin)
        conv = await server.get_conv_or_404(chat["id"])
        await server._deliver_text(conv, admin, text, {}, {})
        await db.lb_wa_log.update_one({"_id": lid}, {"$set": {"status": "sent"}})
    except Exception:
        await db.lb_wa_log.update_one({"_id": lid}, {"$set": {"status": "failed"}})
        log.exception("launcher whatsapp")


async def extend_paid(d: dict, plan: dict) -> str:
    """Client payment: the plan's days are added to the current due date or to the payment date."""
    base = d.get("expires_at") or _today()
    if plan.get("charge_mode") == "add_payment" or base < _today():
        base = _today()
    exp = _plus(base, plan["days"])
    await db.lb_devices.update_one({"_id": d["_id"]}, {"$set": {"expires_at": exp, "blocked": False, "reload_at": now_iso()}})
    return exp


CLIENT_TRIES: dict = {}


def _client_pw(d: dict) -> dict:
    """The client portal password is stored only as a hash; empty keeps the current one."""
    pw = d.pop("client_password", "")
    if pw:
        if len(pw) < 4:
            raise HTTPException(400, "A senha do cliente precisa ter pelo menos 4 caracteres")
        d["client_pw_hash"] = bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()
    return d


async def buy_providers(cfg: dict) -> list[str]:
    """How resellers may buy credits: the platform Mercado Pago and/or the panel owner's own Asaas."""
    out = ["mp"] if cfg["buy_enabled"] else []
    if cfg["buy_asaas"] and (await owner_settings(ROOT))["billing"]["asaas_key"]:
        out.append("asaas")
    return out


async def confirm_payment(d: dict, plan: dict, owner: str, provider: str, amount: int, by: str) -> str:
    """Client paid (automatic or manual): due date moves forward, the TV is told and the client gets a WhatsApp."""
    exp = await extend_paid(d, plan)
    if provider == "manual":  # automatic payments already have their own record
        await db.lb_payments.insert_one({"_id": new_id(), "device_id": d["_id"], "owner": owner, "provider": provider, "amount": amount, "plan_id": plan["_id"],
                                         "status": "paid", "paid_at": now_iso(), "created_at": now_iso(), "by": by})
    await db.lb_notifications.insert_one({"_id": new_id(), "subject": "Pagamento recebido", "text": f"Obrigado! Seu plano vale até {exp[8:10]}/{exp[5:7]}/{exp[:4]}.",
                                          "target": "device", "target_id": d["_id"], "owner": owner, "by": "Sistema", "at": now_iso()})
    if (await owner_settings(owner))["notices"]["paid"] and d.get("whatsapp"):
        asyncio.create_task(whatsapp(d["whatsapp"], d.get("name") or d["code"], f"✅ Pagamento recebido! Sua TV ({d['code']}) está liberada até {exp[8:10]}/{exp[5:7]}/{exp[:4]}."))
    return exp


async def _launcher_cfg(new, cur: dict) -> dict:
    if not isinstance(new, dict):
        return cur
    out = {"apk_file_id": new.get("apk_file_id") or None, "version": str(new.get("version") or "")[:40],
           "version_code": max(0, _int(new.get("version_code"))), "notes": str(new.get("notes") or "")[:500], "updated_at": cur.get("updated_at")}
    if out["apk_file_id"] and not await db.files.find_one({"_id": out["apk_file_id"], "purpose": "launcher"}, {"_id": 1}):
        raise HTTPException(400, "APK da launcher não encontrado")
    if (out["apk_file_id"], out["version_code"]) != (cur.get("apk_file_id"), cur.get("version_code")):
        out["updated_at"] = now_iso()
    return out


SEED_BANNERS = [("PLANOS", "https://static.prod-images.emergentagent.com/jobs/9452e8a6-3a15-4237-ab65-cf7d003bf2f0/images/4c58d1968d1f5770beafc0f63b6256747da76430aab04019831251a4bd3fbb23.jpeg"),
                ("INDIQUE E GANHE", "https://static.prod-images.emergentagent.com/jobs/9452e8a6-3a15-4237-ab65-cf7d003bf2f0/images/1a7ba55dcfdbc61acf1f327412629cbfe26412b84be6af649ca69db4027bebfa.jpeg"),
                ("GANHE UM PIX", "https://static.prod-images.emergentagent.com/jobs/9452e8a6-3a15-4237-ab65-cf7d003bf2f0/images/92e2d9485c837b382d125565a9ac38725dc9146908dc185e58ae490497fc5ec5.jpeg"),
                ("PROMOÇÃO", "https://static.prod-images.emergentagent.com/jobs/9452e8a6-3a15-4237-ab65-cf7d003bf2f0/images/1f11ab9f64b14ae5d3864d277366dcdaf2933d8307b4466da4a1c7a6dae46fea.jpeg")]
APK_LINK_MAX = 500 * 1024 * 1024


def _direct_link(url: str) -> str:
    """Share links from Google Drive and Dropbox turned into direct downloads."""
    m = re.search(r"drive\.google\.com/(?:file/d/|open\?id=|uc\?.*id=)([\w-]+)", url)
    if m:
        return f"https://drive.usercontent.google.com/download?id={m.group(1)}&export=download&confirm=t"
    if "dropbox.com" in url:
        return re.sub(r"([?&])dl=0", r"\1dl=1", url) if "dl=0" in url else url + ("&" if "?" in url else "?") + "dl=1"
    return url


async def _public_host(host: str) -> None:
    import ipaddress
    import socket
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        raise HTTPException(400, "Não consegui acessar o link")
    for inf in infos:
        ip = ipaddress.ip_address(inf[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise HTTPException(400, "Link não permitido")


async def _download_apk(url: str) -> tuple[bytes, str]:
    from urllib.parse import urlparse, unquote
    if not re.match(r"^https?://", url, re.I):
        raise HTTPException(400, "Cole um link começando com http:// ou https://")
    url = _direct_link(url)
    buf = bytearray()
    name = "app.apk"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60, read=120), follow_redirects=False, headers={"User-Agent": "Mozilla/5.0 PulseZoom"}) as c:
            for _ in range(8):  # redirects followed by hand so each hop is checked
                u = urlparse(url)
                await _public_host(u.hostname or "")
                async with c.stream("GET", url) as resp:
                    if resp.is_redirect:
                        url = str(resp.url.join(resp.headers.get("location", "")))
                        continue
                    if resp.is_error:
                        raise HTTPException(400, f"O link respondeu com erro {resp.status_code}")
                    if int(resp.headers.get("content-length") or 0) > APK_LINK_MAX:
                        raise HTTPException(400, "APK maior que 500 MB")
                    cd = resp.headers.get("content-disposition") or ""
                    m = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", cd)
                    name = unquote(m.group(1)) if m else (unquote(u.path.rsplit("/", 1)[-1]) or name)
                    async for chunk in resp.aiter_bytes(1024 * 1024):
                        buf.extend(chunk)
                        if len(buf) > APK_LINK_MAX:
                            raise HTTPException(400, "APK maior que 500 MB")
                    break
            else:
                raise HTTPException(400, "O link redireciona demais")
    except httpx.HTTPError:
        raise HTTPException(400, "Não consegui baixar o APK desse link")
    if bytes(buf[:2]) != b"PK":
        raise HTTPException(400, "O link não leva direto a um arquivo APK (abra o link e copie o endereço do download)")
    return bytes(buf), name[:200] if name.lower().endswith(".apk") else "app.apk"


def _parse_apk(path: str) -> dict:
    from pyaxmlparser import APK
    apk = APK(path)
    icon = None
    try:
        icon_path = apk.get_app_icon()
        if icon_path and icon_path.endswith(".png"):
            icon = apk.get_file(icon_path)
    except Exception:
        icon = None
    try:
        code = int(apk.version_code or 0)
    except (TypeError, ValueError):
        code = 0
    return {"name": apk.application or apk.package, "package": apk.package, "version": apk.version_name or "", "version_code": code, "icon": icon}


# ---------------- panel endpoints (owner and resellers) ----------------
def _build(r: APIRouter, A) -> None:  # noqa: C901
    @r.get("/me")
    async def me(a=Depends(A)):
        cfg = await admin_cfg()
        return {"kind": a["kind"], "id": a["id"], "name": a["name"], "is_admin": a["is_admin"], "company_id": CURRENT_COMPANY.get(),
                "balance": await balance(a["id"]), "limits": cfg["limits"], "prices": cfg["prices"], "buy_enabled": cfg["buy_enabled"],
                "buy_providers": await buy_providers(cfg), "branding": (await owner_settings(a["id"]))["branding"], "branding_until": cfg["branding_until"]}

    @r.get("/whatsapp")
    async def wa_info(a=Depends(A)):
        """The Pulse Zoom WhatsApp connection the notices go out from, plus call rejection (owner only)."""
        from automation import get_settings as auto_settings
        st = await db.wa_connection.find_one({"_id": "singleton"}, {"status": 1, "phone": 1}) or {}
        calls = (await auto_settings())["calls"] if a["kind"] == ROOT else None
        return {"status": st.get("status") or "disconnected", "phone": st.get("phone") if a["kind"] == ROOT else None, "calls": calls}

    @r.put("/whatsapp/calls")
    async def wa_calls(body: dict, a=Depends(A)):
        from automation import get_settings as auto_settings, save_settings as auto_save
        if a["kind"] != ROOT:
            raise HTTPException(403, "Só o dono do painel altera as chamadas")
        msg = str(body.get("message") or "").strip()
        if body.get("block") and len(msg) < 16:
            raise HTTPException(400, "O texto para quem liga precisa ter pelo menos 16 caracteres")
        calls = {**(await auto_settings())["calls"], "block": bool(body.get("block")), **({"message": msg[:500]} if msg else {})}
        await auto_save({"calls": calls})
        await _log(a, "Configurações", f"{'Ligou' if calls['block'] else 'Desligou'} rejeitar chamadas no WhatsApp")
        return calls

    @r.post("/files")
    async def upload(file: UploadFile = File(...), a=Depends(A)):
        ct = file.content_type or ""
        if not (ct.startswith("image/") or ct == "video/mp4"):
            raise HTTPException(400, "Envie uma imagem (PNG, JPG, WEBP) ou vídeo MP4")
        raw = await file.read(60 * 1024 * 1024 + 1)
        if len(raw) > (60 if ct == "video/mp4" else 5) * 1024 * 1024:
            raise HTTPException(400, "Arquivo grande demais (imagem até 5 MB, vídeo até 60 MB)")
        att = await save_file(raw, file.filename or "arquivo", ct, uploaded_by=a["id"])
        await db.files.update_one({"_id": att["file_id"]}, {"$set": {"purpose": "launcher"}})
        return {"file_id": att["file_id"]}

    @r.post("/apk-upload")
    async def apk_upload_start(body: dict, a=Depends(A)):
        from uploads import UploadInit, start_upload
        return await start_upload(UploadInit(filename=str(body.get("filename") or "app.apk")[:200], content_type="application/vnd.android.package-archive",
                                             size=int(body.get("size") or 0)), f"lb:{a['id']}")

    @r.post("/apk")
    async def apk_finish(upload_id: str = Form(...), a=Depends(A)):
        """APK sent in pieces: stored, and name, icon and version read from the file itself."""
        from uploads import finish_upload, take_upload
        fh, name, _ct = await take_upload(upload_id, f"lb:{a['id']}")
        try:
            raw = fh.read()
        finally:
            fh.close()
            await finish_upload(upload_id)
        return await _store_apk(raw, name, a)

    @r.post("/apk-link")
    async def apk_from_link(body: dict, a=Depends(A)):
        """The panel downloads the APK from a pasted link and reads name, icon and version like an upload."""
        raw, name = await _download_apk(str(body.get("url") or "").strip())
        return await _store_apk(raw, name, a)

    async def _store_apk(raw: bytes, name: str, a: dict) -> dict:
        if raw[:2] != b"PK":
            raise HTTPException(400, "O arquivo não é um APK válido")
        att = await save_file(raw, name or "app.apk", "application/vnd.android.package-archive", uploaded_by=a["id"])
        await db.files.update_one({"_id": att["file_id"]}, {"$set": {"purpose": "launcher"}})
        import tempfile
        info = {"name": "", "package": "", "version": ""}
        try:
            with tempfile.NamedTemporaryFile(suffix=".apk") as t:
                t.write(raw)
                t.flush()
                info = await asyncio.wait_for(asyncio.to_thread(_parse_apk, t.name), timeout=600)
        except Exception:
            log.warning("apk parse failed", exc_info=True)
        icon_id = None
        if info.get("icon"):
            ic = await save_file(info["icon"], "icone.png", "image/png", uploaded_by=a["id"])
            await db.files.update_one({"_id": ic["file_id"]}, {"$set": {"purpose": "launcher"}})
            icon_id = ic["file_id"]
        return {"apk_file_id": att["file_id"], "name": info.get("name") or "", "package": info.get("package") or "",
                "version": info.get("version") or "", "version_code": info.get("version_code") or 0, "icon_file_id": icon_id, "size": len(raw)}

    # items
    @r.get("/items")
    async def list_items(a=Depends(A)):
        docs = await db.lb_items.find(await _q(a)).sort([("kind", 1), ("order", 1), ("name", 1)]).to_list(2000)
        used: dict = {}
        async for lay in db.lb_layouts.find(await _q(a), {"main_ids": 1, "app_ids": 1, "banner_ids": 1}):
            for x in {*lay.get("main_ids", []), *lay.get("app_ids", []), *lay.get("banner_ids", [])}:
                used[x] = used.get(x, 0) + 1
        return [{**_out(d), "layouts": used.get(d["_id"], 0)} for d in docs]

    @r.post("/items")
    async def add_item(body: ItemIn, a=Depends(A)):
        await _check_children(body, a)
        if body.kind == "app":
            lim = (await admin_cfg())["limits"]["apps"]
            if await db.lb_items.count_documents({"kind": "app", "owner": a["id"]}) >= lim:
                raise HTTPException(400, f"Limite de {lim} aplicativos atingido")
        d = {"_id": new_id(), **body.model_dump(), "owner": a["id"], "created_at": now_iso()}
        await db.lb_items.insert_one(d)
        await _log(a, "Launcher", f"Adicionou {body.kind} {body.name}")
        return _out(d)

    async def _check_children(body: ItemIn, a: dict) -> None:
        """Drawers and background packs may only hold this panel's own items; a pack needs at least 2 backgrounds."""
        if body.kind not in ("drawer", "bgpack"):
            return
        want = {"bgpack": ["background"], "drawer": ["app", "link"]}[body.kind]
        ok = await db.lb_items.count_documents({"_id": {"$in": body.item_ids}, "owner": a["id"], "kind": {"$in": want}})
        if ok != len(set(body.item_ids)):
            raise HTTPException(400, "Escolha apenas itens do seu painel")
        if body.kind == "bgpack" and len(set(body.item_ids)) < 2:
            raise HTTPException(400, "O pacote precisa de pelo menos 2 planos de fundo")

    @r.put("/items/{iid}")
    async def edit_item(iid: str, body: ItemIn, a=Depends(A)):
        old = await _own(db.lb_items, a, iid)
        await _check_children(body, a)
        patch = body.model_dump()
        if old.get("apk_file_id") and patch["apk_file_id"] != old["apk_file_id"]:
            patch["apk_updated_at"] = now_iso()
        await db.lb_items.update_one({"_id": iid}, {"$set": patch})
        await _log(a, "Launcher", f"Editou {body.kind} {body.name}")
        return {"ok": True}

    @r.delete("/items/{iid}")
    async def del_item(iid: str, a=Depends(A)):
        d = await _own(db.lb_items, a, iid)
        await db.lb_layouts.update_many({}, {"$pull": {"banner_ids": iid, "app_ids": iid, "main_ids": iid, "release_ids": iid, "required_ids": iid}})
        await db.lb_items.update_many({"kind": {"$in": ["drawer", "bgpack"]}}, {"$pull": {"item_ids": iid}})
        await db.lb_layouts.update_many({"background_id": iid}, {"$set": {"background_id": None}})
        await db.lb_items.delete_one({"_id": iid})
        await _log(a, "Launcher", f"Excluiu {d['kind']} {d['name']}")
        return {"ok": True}

    # layouts
    @r.get("/layouts")
    async def list_layouts(a=Depends(A)):
        counts = {g["_id"]: g["n"] async for g in db.lb_devices.aggregate([{"$match": await _q(a)}, {"$group": {"_id": "$layout_id", "n": {"$sum": 1}}}])}
        return [{**_out(d), "devices": counts.get(d["_id"], 0)} for d in await db.lb_layouts.find(await _q(a)).sort("name", 1).to_list(500)]

    @r.post("/layouts")
    async def add_layout(body: LayoutIn, a=Depends(A)):
        lim = (await admin_cfg())["limits"]["layouts"]
        if await db.lb_layouts.count_documents({"owner": a["id"]}) >= lim:
            raise HTTPException(400, f"Limite de {lim} layouts atingido")
        d = {"_id": new_id(), **body.model_dump(), "owner": a["id"], "created_at": now_iso()}
        await db.lb_layouts.insert_one(d)
        await _log(a, "Launcher", f"Criou o layout {body.name}")
        return _out(d)

    @r.put("/layouts/{lid}")
    async def edit_layout(lid: str, body: LayoutIn, a=Depends(A)):
        await _own(db.lb_layouts, a, lid)
        await db.lb_layouts.update_one({"_id": lid}, {"$set": body.model_dump()})
        await db.lb_devices.update_many({"layout_id": lid}, {"$set": {"reload_at": now_iso()}})
        await _log(a, "Launcher", f"Editou o layout {body.name}")
        return {"ok": True}

    @r.post("/layouts/{lid}/copy")
    async def copy_layout(lid: str, a=Depends(A)):
        d = await _own(db.lb_layouts, a, lid)
        return await add_layout(LayoutIn(**{**{k: v for k, v in d.items() if k in LayoutIn.model_fields}, "name": f"{d['name']} (cópia)"[:80]}), a)

    @r.delete("/layouts/{lid}")
    async def del_layout(lid: str, a=Depends(A)):
        d = await _own(db.lb_layouts, a, lid)
        await db.lb_devices.update_many({"layout_id": lid}, {"$set": {"layout_id": None}})
        await db.lb_layouts.delete_one({"_id": lid})
        await _log(a, "Launcher", f"Excluiu o layout {d['name']}")
        return {"ok": True}

    # themes and plans (simple lists)
    for coll, Model, label in (("lb_themes", ThemeIn, "tema"), ("lb_plans", PlanIn, "plano")):
        def mk(coll=coll, Model=Model, label=label):
            path = "/" + coll[3:]

            @r.get(path)
            async def lst(a=Depends(A)):
                return [_out(d) for d in await db[coll].find(await _q(a)).sort("name", 1).to_list(500)]

            @r.post(path)
            async def add(body: Model, a=Depends(A)):
                d = {"_id": new_id(), **body.model_dump(), "owner": a["id"], "created_at": now_iso()}
                if coll == "lb_themes" and body.default:
                    await db.lb_themes.update_many({"owner": a["id"]}, {"$set": {"default": False}})
                await db[coll].insert_one(d)
                await _log(a, "Launcher", f"Criou o {label} {body.name}")
                return _out(d)

            @r.put(path + "/{oid}")
            async def edit(oid: str, body: Model, a=Depends(A)):
                await _own(db[coll], a, oid)
                if coll == "lb_themes" and body.default:
                    await db.lb_themes.update_many({"owner": a["id"]}, {"$set": {"default": False}})
                await db[coll].update_one({"_id": oid}, {"$set": body.model_dump()})
                return {"ok": True}

            @r.delete(path + "/{oid}")
            async def rm(oid: str, a=Depends(A)):
                d = await _own(db[coll], a, oid)
                await db[coll].delete_one({"_id": oid})
                await _log(a, "Launcher", f"Excluiu o {label} {d['name']}")
                return {"ok": True}
        mk()

    # devices
    @r.get("/devices")
    async def list_devices(q: str = "", page: int = 1, expiring: bool = False, state: str = "", sort: str = "recent", a=Depends(A)):
        f = await _q(a)
        t = _today()
        f.update({"active": {"expires_at": {"$gte": t}, "blocked": {"$ne": True}}, "expired": {"expires_at": {"$lt": t}, "blocked": {"$ne": True}},
                  "blocked": {"blocked": True}, "trial": {"trial": True}, "soon": {"expires_at": {"$gte": t, "$lte": _plus(t, 5)}, "blocked": {"$ne": True}}}.get(state, {}))
        if expiring:
            f["expires_at"] = {"$gte": _today(), "$lte": _plus(_today(), 5)}
            f["blocked"] = {"$ne": True}
        if q.strip():
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            f["$or"] = [{"code": {"$regex": re.escape(_norm(q) or q.strip()), "$options": "i"}}, {"name": rx}, {"whatsapp": rx}]
        total = await db.lb_devices.count_documents(f)
        order = {"name": [("name", 1)], "expires": [("expires_at", 1)], "old": [("created_at", 1)]}.get(sort, [("created_at", -1)])
        docs = await db.lb_devices.find(f).sort(order).skip(max(0, page - 1) * 20).limit(20).to_list(20)
        rnames = {x["_id"]: x["name"] async for x in db.lb_resellers.find({}, {"name": 1})}
        soon = _plus(_today(), 5)
        items = []
        for d in docs:
            st = await device_state(d)
            items.append({**_out(d), "state": st, "warn": st == "active" and d["expires_at"] <= soon,
                          "owner_name": "Você" if d.get("owner", ROOT) == a["id"] else rnames.get(d.get("owner"), "Painel principal")})
        return {"items": items, "total": total, "page": page, "pages": max(1, -(-total // 20))}

    async def _check_refs(body, a) -> None:
        if body.layout_id:
            await _own(db.lb_layouts, a, body.layout_id)
        if body.plan_id:
            await _own(db.lb_plans, a, body.plan_id)

    async def _check_code(code: str, did: str | None) -> str:
        c = _norm(code)
        if len(c) < 3:
            raise HTTPException(400, "Código do dispositivo inválido")
        if await db.lb_devices.find_one({"code": c, "_id": {"$ne": did}}, {"_id": 1}):
            raise HTTPException(400, "Já existe um dispositivo com esse ID")
        return c

    @r.post("/devices")
    async def add_device(body: NewDeviceIn, a=Depends(A)):
        """Cadastro gasta 1 crédito: a licença vale 1 ou 2 anos e o vencimento do cliente segue o plano."""
        if not body.name.strip():
            raise HTTPException(400, "Informe o nome do cliente")
        trial = await db.lb_devices.find_one({"code": _norm(body.code), "trial": True}, {"_id": 1, "layout_id": 1})
        code = await _check_code(body.code, trial and trial["_id"])
        if trial and not body.layout_id:
            body.layout_id = trial.get("layout_id")
        await _check_refs(body, a)
        await spend(a["id"], body.credit)
        plan = await db.lb_plans.find_one({"_id": body.plan_id}) if body.plan_id else None
        data = _client_pw(body.model_dump(exclude={"credit"}))
        d = {"_id": new_id(), **data, "code": code, "owner": a["id"], "blocked": False, "created_at": now_iso(),
             "license_until": _plus(_today(), PLAN_DAYS[body.credit]),
             "expires_at": body.expires_at or _plus(_today(), plan["days"] if plan else PLAN_DAYS[body.credit])}
        if trial:  # the free test becomes the real activation (same ID, same box)
            d["_id"], d["trial"], d["layout_id"] = trial["_id"], False, body.layout_id
            await db.lb_devices.replace_one({"_id": trial["_id"]}, d)
        else:
            await db.lb_devices.insert_one(d)
        await db.lb_waiting.update_one({"_id": code}, {"$set": {"used_at": now_iso()}})
        await _log(a, "Ativação", f"Cadastrou {code} {body.name} · 1 crédito {PLAN_LABEL[body.credit]}".strip(), kind="recharge", plan=body.credit, credits=-1, device=code, device_id=d["_id"])
        return _out(d)

    @r.put("/devices/{did}")
    async def edit_device(did: str, body: DeviceIn, a=Depends(A)):
        old = await _own(db.lb_devices, a, did)
        await _check_refs(body, a)
        data = {**_client_pw(body.model_dump()), "code": await _check_code(body.code, did), "reload_at": now_iso()}
        if not data.get("expires_at"):
            data["expires_at"] = old.get("expires_at")
        await db.lb_devices.update_one({"_id": did}, {"$set": data})
        await _log(a, "Dispositivo", f"Editou {data['code']} {body.name}".strip(), device=data["code"], device_id=did)
        return {"ok": True}

    @r.delete("/devices/{did}")
    async def del_device(did: str, a=Depends(A)):
        d = await _own(db.lb_devices, a, did)
        await db.lb_devices.delete_one({"_id": did})
        await _log(a, "Dispositivo", f"Excluiu {d['code']}", device=d["code"])
        return {"ok": True}

    @r.post("/devices/{did}/renew")
    async def renew(did: str, body: dict, a=Depends(A)):
        """Recarga: 1 crédito anual soma 1 ano na licença e no vencimento."""
        d = await _own(db.lb_devices, a, did)
        plan = body.get("credit") if body.get("credit") in PLAN_DAYS else "annual"
        await spend(a["id"], plan)
        days = PLAN_DAYS[plan]
        lic = _plus(max(d.get("license_until") or _today(), _today()), days)
        exp = _plus(max(d.get("expires_at") or _today(), _today()), days)
        await db.lb_devices.update_one({"_id": did}, {"$set": {"license_until": lic, "expires_at": exp, "blocked": False, "keep_unlocked": False, "reload_at": now_iso()}})
        await _log(a, "Recarga", f"{d['code']} até {exp[8:10]}/{exp[5:7]}/{exp[:4]} · 1 crédito {PLAN_LABEL[plan]}", kind="recharge", plan=plan, credits=-1, device=d["code"], device_id=did)
        return {"ok": True, "expires_at": exp}

    @r.post("/devices/renew-bulk")
    async def renew_bulk(body: dict, a=Depends(A)):
        ok, fail = 0, []
        for did in list(body.get("ids") or [])[:200]:
            try:
                await renew(did, {"credit": body.get("credit")}, a)
                ok += 1
            except HTTPException as e:
                fail.append(e.detail)
                if "crédito" in str(e.detail).lower():
                    break
        return {"renewed": ok, "errors": fail[:5]}

    @r.post("/devices/{did}/action")
    async def device_action(did: str, body: dict, a=Depends(A)):
        d = await _own(db.lb_devices, a, did)
        act = body.get("action")
        soon = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
        patches = {"block": {"blocked": True}, "unblock": {"blocked": False, "keep_unlocked": False}, "reload": {"reload_at": now_iso()},
                   "passwords_off": {"pw_off_until": soon, "reload_at": now_iso()}, "no_cache": {"no_cache_until": soon, "reload_at": now_iso()}}
        if act == "expiry":
            exp = str(body.get("expires_at") or "")[:10]
            try:
                date.fromisoformat(exp)
            except ValueError:
                raise HTTPException(400, "Data inválida")
            patch = {"expires_at": exp, "reload_at": now_iso()}
        elif act == "swap":
            new = await _check_code(str(body.get("code") or ""), did)
            if new == d["code"]:
                raise HTTPException(400, "O ID novo é igual ao atual")
            patch = {"code": new, "reload_at": now_iso(), "box": None, "last_seen": None,
                     "swaps": (d.get("swaps") or [])[-19:] + [{"from": d["code"], "to": new, "at": now_iso(), "by": a["name"]}]}
            if str(body.get("name") or "").strip():
                patch["name"] = str(body["name"]).strip()[:120]
            await db.lb_waiting.update_one({"_id": new}, {"$set": {"used_at": now_iso()}})
        elif act == "paid":
            plan = await db.lb_plans.find_one({"_id": d.get("plan_id")}) if d.get("plan_id") else None
            if not plan:
                raise HTTPException(400, "Escolha um plano para o cliente antes de dar baixa")
            exp = await confirm_payment(d, plan, d.get("owner", ROOT), "manual", plan["price_cents"], a["name"])
            await _log(a, "Pagamento", f"Baixa manual de {d['code']} ({plan['name']}) · vence {exp[8:10]}/{exp[5:7]}/{exp[:4]}", device=d["code"], device_id=did)
            return {"ok": True, "expires_at": exp}
        elif act in patches:
            patch = patches[act]
        else:
            raise HTTPException(400, "Ação inválida")
        await db.lb_devices.update_one({"_id": did}, {"$set": patch})
        labels = {"block": "Bloqueou", "unblock": "Desbloqueou", "reload": "Recarregou a launcher de", "passwords_off": "Desativou as senhas (15 min) de",
                  "no_cache": "Desativou o cache de", "expiry": f"Alterou o vencimento para {patch.get('expires_at', '')} de", "swap": f"Trocou para o ID {patch.get('code', '')} o"}
        await _log(a, "Dispositivo", f"{labels[act]} {d['code']}", device=d["code"], device_id=did)
        return {"ok": True}

    @r.post("/seed-default")
    async def seed_default(a=Depends(A)):
        """Owner's real starting data (idempotent by name): 6 apps + YouTube/PremiumTube, 4 banners, 4 plans and the 'Padrao' layout."""
        if a["kind"] != ROOT or not a.get("is_admin"):
            raise HTTPException(403, "Só o administrador")
        made = []

        async def item(kind, name, **kw):
            old = await db.lb_items.find_one({"kind": kind, "name": name, "owner": ROOT})
            if old:
                return old["_id"]
            d = {"_id": new_id(), **ItemIn(kind=kind, name=name, **kw).model_dump(), "owner": ROOT, "created_at": now_iso()}
            await db.lb_items.insert_one(d)
            made.append(f"{kind} {name}")
            return d["_id"]

        apps = {n: await item("app", n, version=v, source="manual") for n, v in
                [("BABUTV", "11.9.0"), ("BLADETV", "11.8.0"), ("IBO REVENDA", "5.0"), ("UNIPLAY", "11.9.0"), ("UNITV", "4.23.0"), ("WPLAY", "12.1.2")]}
        apps["YouTube"] = await item("app", "YouTube", package="com.google.android.youtube.tv", source="package")
        apps["PremiumTube"] = await item("app", "PremiumTube", source="package")
        banners = []
        async with httpx.AsyncClient(timeout=60) as c:
            for name, url in SEED_BANNERS:
                if not await db.lb_items.find_one({"kind": "banner", "name": name, "owner": ROOT}, {"_id": 1}):
                    try:
                        resp = await c.get(url)
                        resp.raise_for_status()
                        raw = resp.content
                    except httpx.HTTPError:
                        continue  # banner skipped; the owner can add it later
                    att = await save_file(raw, f"{name}.jpg", "image/jpeg", uploaded_by=a["id"])
                    await db.files.update_one({"_id": att["file_id"]}, {"$set": {"purpose": "launcher"}})
                    banners.append(await item("banner", name, file_id=att["file_id"]))
                else:
                    banners.append((await db.lb_items.find_one({"kind": "banner", "name": name, "owner": ROOT}))["_id"])
        for name, cents, days, period in [("Mensal", 3500, 30, "monthly"), ("Trimestral", 10500, 120, "quarterly"), ("Semestral", 17500, 180, "semiannual"), ("Anual", 30000, 365, "annual")]:
            if not await db.lb_plans.find_one({"name": name, "owner": ROOT}, {"_id": 1}):
                await db.lb_plans.insert_one({"_id": new_id(), **PlanIn(name=name, price_cents=cents, days=days, period=period, charge_mode="add_current").model_dump(), "owner": ROOT, "created_at": now_iso()})
                made.append(f"plano {name}")
        if not await db.lb_layouts.find_one({"name": "Padrao", "owner": ROOT}, {"_id": 1}):
            lay = LayoutIn(name="Padrao", logo_pos="left", icon_size="md", clock_size="lg", banner_pos="right", main_ids=[apps["BLADETV"], apps["UNIPLAY"]],
                           app_ids=[apps[n] for n in ("UNITV", "WPLAY", "BABUTV", "YouTube", "PremiumTube")], banner_ids=banners)
            await db.lb_layouts.insert_one({"_id": new_id(), **lay.model_dump(), "owner": ROOT, "created_at": now_iso()})
            made.append("layout Padrao")
        await db.lb_admin.update_one({"_id": "cfg", "limits": {"$exists": False}}, {"$set": {"limits": {"layouts": 50, "apps": 50}}}, upsert=False)
        await _log(a, "Launcher", f"Instalou os dados padrão ({len(made)} itens novos)")
        return {"created": made}

    @r.get("/whatsapp/queue")
    async def wa_queue(a=Depends(A)):
        if a["kind"] != ROOT:
            raise HTTPException(403, "Só o dono do painel")
        return [{"id": x.pop("_id"), **x} for x in await db.lb_wa_log.find({}).sort("at", -1).limit(50).to_list(50)]

    # client notes (soft delete)
    @r.get("/devices/{did}/notes")
    async def list_notes(did: str, q: str = "", page: int = 1, a=Depends(A)):
        await _own(db.lb_devices, a, did)
        f = {"device_id": did, "deleted": {"$ne": True}}
        if q.strip():
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            f["$or"] = [{"subject": rx}, {"text": rx}]
        total = await db.lb_notes.count_documents(f)
        rows = await db.lb_notes.find(f).sort("at", -1).skip(max(0, page - 1) * 10).limit(10).to_list(10)
        return {"total": total, "items": [{"id": x.pop("_id"), **x} for x in rows]}

    @r.post("/devices/{did}/notes")
    async def add_note(did: str, body: dict, a=Depends(A)):
        await _own(db.lb_devices, a, did)
        subj, text = str(body.get("subject") or "").strip()[:120], str(body.get("text") or "").strip()[:2000]
        if not subj or not text:
            raise HTTPException(400, "Informe o assunto e a anotação")
        n = {"_id": new_id(), "device_id": did, "subject": subj, "text": text, "by": a["name"], "at": now_iso()}
        await db.lb_notes.insert_one(n)
        return {"id": n.pop("_id"), **n}

    @r.delete("/devices/{did}/notes/{nid}")
    async def del_note(did: str, nid: str, a=Depends(A)):
        await _own(db.lb_devices, a, did)
        r = await db.lb_notes.update_one({"_id": nid, "device_id": did, "deleted": {"$ne": True}}, {"$set": {"deleted": True, "deleted_by": a["name"], "deleted_at": now_iso()}})
        if not r.matched_count:
            raise HTTPException(404, "Anotação não encontrada")
        return {"ok": True}

    # external API key (owner only; only the hash is stored, shown once)
    @r.get("/api-key")
    async def api_key_info(a=Depends(A)):
        if a["kind"] != ROOT or not a.get("is_admin"):
            raise HTTPException(403, "Só o administrador")
        k = await db.lb_api_keys.find_one({"revoked": {"$ne": True}}, sort=[("created_at", -1)])
        return {"active": bool(k), "hint": k and k["hint"], "created_at": k and k["created_at"]}

    @r.post("/api-key")
    async def api_key_new(a=Depends(A)):
        import hashlib
        import secrets as _s
        if a["kind"] != ROOT or not a.get("is_admin"):
            raise HTTPException(403, "Só o administrador")
        await db.lb_api_keys.update_many({"revoked": {"$ne": True}}, {"$set": {"revoked": True, "revoked_at": now_iso()}})
        key = "pzl_" + _s.token_urlsafe(32)
        await db.lb_api_keys.insert_one({"_id": new_id(), "hash": hashlib.sha256(key.encode()).hexdigest(), "hint": key[:8] + "…" + key[-4:], "created_at": now_iso()})
        await _log(a, "API", "Gerou uma nova chave da API externa")
        return {"key": key}

    @r.delete("/api-key")
    async def api_key_revoke(a=Depends(A)):
        if a["kind"] != ROOT or not a.get("is_admin"):
            raise HTTPException(403, "Só o administrador")
        await db.lb_api_keys.update_many({"revoked": {"$ne": True}}, {"$set": {"revoked": True, "revoked_at": now_iso()}})
        await _log(a, "API", "Revogou a chave da API externa")
        return {"ok": True}

    @r.post("/waiting-devices/{code}/hide")
    async def hide_waiting(code: str, a=Depends(A)):
        await db.lb_waiting.update_one({"_id": _norm(code)}, {"$set": {"used_at": now_iso()}})
        return {"ok": True}

    @r.get("/waiting-devices")
    async def waiting_devices(a=Depends(A)):
        """TV Boxes that opened the launcher in the last 24 h with an ID nobody registered yet."""
        since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        rows = await db.lb_waiting.find({"seen_at": {"$gte": since}, "used_at": None}).sort("seen_at", -1).to_list(20)
        taken = {x["code"] async for x in db.lb_devices.find({"code": {"$in": [w["_id"] for w in rows]}}, {"code": 1})}
        return [{"code": w["_id"], "seen_at": w["seen_at"]} for w in rows if w["_id"] not in taken]

    @r.get("/devices/{did}/logs")
    async def device_logs(did: str, a=Depends(A)):
        d = await _own(db.lb_devices, a, did)
        return [_out(x) for x in await db.lb_logs.find({"$or": [{"device_id": did}, {"device": d["code"]}]}).sort("at", -1).to_list(100)]

    # resellers
    @r.get("/resellers")
    async def list_resellers(a=Depends(A)):
        s = await scope(a)
        f = {} if s is None else {"parent": {"$in": s}}
        counts = {g["_id"]: g["n"] async for g in db.lb_devices.aggregate([{"$group": {"_id": "$owner", "n": {"$sum": 1}}}])}
        names = {x["_id"]: x["name"] async for x in db.lb_resellers.find({}, {"name": 1})}
        return [{**_out(d), "devices": counts.get(d["_id"], 0), "parent_name": names.get(d.get("parent"), "Painel principal")}
                for d in await db.lb_resellers.find(f).sort("name", 1).to_list(2000)]

    @r.post("/resellers")
    async def add_reseller(body: ResellerIn, a=Depends(A)):
        if await db.lb_resellers.find_one({"username": body.username.lower()}, {"_id": 1}):
            raise HTTPException(400, "Esse login já existe")
        bal = await balance(a["id"])
        for plan in ("annual", "two_years"):
            if getattr(body, plan) > bal[plan]:
                raise HTTPException(400, f"Sem créditos {PLAN_LABEL[plan]} suficientes")
        spent = []
        try:
            for plan in ("annual", "two_years"):
                if getattr(body, plan):
                    await spend(a["id"], plan, getattr(body, plan))
                    spent.append(plan)
        except HTTPException:
            for plan in spent:  # give back what was taken before the failure (no change to the credits' validity)
                col, key = (db.lb_wallet, "wallet") if a["id"] == ROOT else (db.lb_resellers, a["id"])
                await col.update_one({"_id": key}, {"$inc": {plan: getattr(body, plan)}})
            raise
        d = {"_id": new_id(), "name": body.name, "username": body.username.lower(), "phone": body.phone, "parent": a["id"],
             "pw_hash": bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode(), "annual": 0, "two_years": 0, "blocked": False, "created_at": now_iso()}
        await db.lb_resellers.insert_one(d)
        for plan in ("annual", "two_years"):
            if getattr(body, plan):
                await give(d["_id"], plan, getattr(body, plan))
        await _log(a, "Revenda", f"Criou a revenda {body.name} ({d['username']}) com {body.annual} anual e {body.two_years} de 2 anos", kind="credit_out")
        for plan in ("annual", "two_years"):
            if getattr(body, plan):
                await _log(a, "Créditos recebidos", f"{getattr(body, plan)} crédito(s) {PLAN_LABEL[plan]} iniciais de {a['name']}", kind="credit_in", owner=d["_id"],
                           plan=plan, credits=getattr(body, plan))
        ns = await owner_settings(a["id"])
        if ns["notices"]["new_reseller"] and ns["notices"].get("admin_phone"):
            asyncio.create_task(whatsapp(ns["notices"]["admin_phone"], "Avisos Launcher", f"📺 Nova revenda no Launcher Box: *{body.name}* ({d['username']}), criada por {a['name']}."))
        return _out(d)

    @r.patch("/resellers/{rid}")
    async def edit_reseller(rid: str, body: ResellerEdit, a=Depends(A)):
        rv = await db.lb_resellers.find_one(await _q(a, {"_id": rid}) if a["kind"] == ROOT else {"_id": rid, "parent": {"$in": await scope(a)}})
        if not rv:
            raise HTTPException(404, "Revenda não encontrada")
        patch = {k: v for k, v in body.model_dump().items() if v is not None and k != "password"}
        if body.password:
            patch["pw_hash"] = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
        await db.lb_resellers.update_one({"_id": rid}, {"$set": patch})
        await _log(a, "Revenda", f"Alterou a revenda {rv['name']}: {', '.join(k for k in body.model_dump() if body.model_dump()[k] is not None)}")
        return {"ok": True}

    @r.post("/resellers/{rid}/credits")
    async def move_credits(rid: str, body: CreditsIn, a=Depends(A)):
        """Adicionar (qty > 0) sai do saldo de quem envia; deduzir (qty < 0) volta para ele. O dono do painel pode lançar sem saldo."""
        s = await scope(a)
        rv = await db.lb_resellers.find_one({"_id": rid, **({} if s is None else {"parent": {"$in": s}})})
        if not rv or body.qty == 0:
            raise HTTPException(404 if not rv else 400, "Revenda não encontrada" if not rv else "Informe a quantidade")
        n = abs(body.qty)
        if body.qty > 0:
            if a["kind"] != ROOT or not a["is_admin"]:
                await spend(a["id"], body.plan, n)
            await give(rid, body.plan, n)
        else:
            if not (await db.lb_resellers.update_one({"_id": rid, body.plan: {"$gte": n}}, {"$inc": {body.plan: -n}})).modified_count:
                raise HTTPException(400, "A revenda não tem esse saldo")
            if not (a["kind"] == ROOT and a["is_admin"]):  # the admin adds without spending, so a deduction is not credited back either
                await give(a["id"], body.plan, n)
        txt = f"{n} crédito(s) {PLAN_LABEL[body.plan]} {'para' if body.qty > 0 else 'de'} {rv['name']}"
        await _log(a, "Créditos enviados" if body.qty > 0 else "Créditos deduzidos", txt, kind="credit_out", plan=body.plan, credits=-body.qty)
        await _log(a, "Créditos recebidos" if body.qty > 0 else "Créditos deduzidos", f"{n} crédito(s) {PLAN_LABEL[body.plan]} {'de' if body.qty > 0 else 'por'} {a['name']}",
                   kind="credit_in", owner=rid, plan=body.plan, credits=body.qty)
        if (await owner_settings(a["id"]))["notices"]["credits"] and rv.get("phone"):
            asyncio.create_task(whatsapp(rv["phone"], rv["name"], f"📺 Launcher Box: {'+' if body.qty > 0 else '-'}{n} crédito(s) {PLAN_LABEL[body.plan]} na sua conta."))
        return {"ok": True}

    @r.delete("/resellers/{rid}")
    async def del_reseller(rid: str, a=Depends(A)):
        s = await scope(a)
        rv = await db.lb_resellers.find_one({"_id": rid, **({} if s is None else {"parent": {"$in": s}})})
        if not rv:
            raise HTTPException(404, "Revenda não encontrada")
        if rv.get("annual") or rv.get("two_years") or await db.lb_resellers.find_one({"parent": rid}, {"_id": 1}) \
                or await db.lb_devices.find_one({"owner": rid}, {"_id": 1}):
            raise HTTPException(400, "Recolha os créditos e mova os clientes e sub-revendas antes de excluir (ou bloqueie a revenda)")
        await db.lb_resellers.delete_one({"_id": rid})
        await _log(a, "Revenda", f"Excluiu a revenda {rv['name']}")
        return {"ok": True}

    # credits bought with Mercado Pago (the panel owner's account)
    @r.post("/credits/buy")
    async def buy_credits(body: CreditsIn, a=Depends(A)):
        import saas
        cfg = await admin_cfg()
        price = cfg["prices"].get(body.plan) or 0
        if a["kind"] == ROOT or body.provider not in await buy_providers(cfg) or price <= 0 or body.qty < 1:
            raise HTTPException(400, "Compra de créditos indisponível")
        oid = new_id()
        desc = f"{body.qty} crédito(s) {PLAN_LABEL[body.plan]} Launcher Box"
        if body.provider == "asaas":
            key = (await owner_settings(ROOT))["billing"]["asaas_key"]
            doc = "".join(x for x in body.cpf if x.isdigit())
            if len(doc) not in (11, 14):
                raise HTTPException(400, "Informe o CPF ou CNPJ para pagar pelo Asaas")
            h = {"access_token": key, "Content-Type": "application/json"}
            async with httpx.AsyncClient(timeout=20) as c:
                cus = await c.post(f"{asaas_url(key)}/customers", headers=h, json={"name": a["name"], "cpfCnpj": doc, "externalReference": f"lbr:{a['id']}"})
                if cus.is_error:
                    raise HTTPException(400, "O Asaas recusou o CPF/CNPJ informado")
                pay = await c.post(f"{asaas_url(key)}/payments", headers=h, json={"customer": cus.json()["id"], "billingType": "UNDEFINED", "value": round(price * body.qty / 100, 2),
                                                                                  "dueDate": _plus(_today(), 3), "description": desc, "externalReference": f"lbc:{oid}"})
                if pay.is_error:
                    raise HTTPException(400, "O Asaas recusou a cobrança")
                pj = pay.json()
                qrr = await c.get(f"{asaas_url(key)}/payments/{pj['id']}/pixQrCode", headers=h)
                qr = qrr.json() if not qrr.is_error else {}
            await db.lb_orders.insert_one({"_id": oid, "owner": a["id"], "plan": body.plan, "qty": body.qty, "amount": price * body.qty, "provider": "asaas",
                                           "ext_id": pj["id"], "status": "pending", "created_at": now_iso()})
            return {"order_id": oid, "qr_code": qr.get("payload"), "qr_base64": qr.get("encodedImage"), "amount": price * body.qty,
                    "invoice_url": pj.get("invoiceUrl"), "provider": "asaas"}
        saas.MP_ACCOUNT.set(None)
        p = await saas.mp_request("POST", "/v1/payments", idem=oid, json={
            "transaction_amount": round(price * body.qty / 100, 2), "payment_method_id": "pix", "description": desc,
            "payer": {"email": f"revenda-{a['id'][:8]}@pulsezoom.online"}, "external_reference": f"lbc:{oid}"})
        tx = (p.get("point_of_interaction") or {}).get("transaction_data") or {}
        await db.lb_orders.insert_one({"_id": oid, "owner": a["id"], "plan": body.plan, "qty": body.qty, "amount": price * body.qty, "mp_id": str(p["id"]),
                                       "status": "pending", "created_at": now_iso()})
        return {"order_id": oid, "qr_code": tx.get("qr_code"), "qr_base64": tx.get("qr_code_base64"), "amount": price * body.qty}

    @r.get("/credits/orders/{oid}")
    async def order_status(oid: str, a=Depends(A)):
        import saas
        o = await db.lb_orders.find_one({"_id": oid, "owner": a["id"]})
        if not o:
            raise HTTPException(404, "Pedido não encontrado")
        if o["status"] == "pending":
            if o.get("provider") == "asaas":
                key = (await owner_settings(ROOT))["billing"]["asaas_key"]
                async with httpx.AsyncClient(timeout=20) as c:
                    st = (await c.get(f"{asaas_url(key)}/payments/{o['ext_id']}", headers={"access_token": key})).json().get("status")
                approved = st in ("RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH")
            else:
                saas.MP_ACCOUNT.set(None)
                approved = (await saas.mp_request("GET", f"/v1/payments/{o['mp_id']}")).get("status") == "approved"
            if approved and (await db.lb_orders.update_one({"_id": oid, "status": "pending"}, {"$set": {"status": "paid", "paid_at": now_iso()}})).modified_count:
                await give(a["id"], o["plan"], o["qty"])
                await _log(a, "Créditos recebidos", f"Compra de {o['qty']} crédito(s) {PLAN_LABEL[o['plan']]} pelo {'Asaas' if o.get('provider') == 'asaas' else 'Mercado Pago'}", kind="credit_in", plan=o["plan"], credits=o["qty"])
                o["status"] = "paid"
        return {"status": o["status"]}

    @r.post("/credits")
    async def recharge(body: CreditsIn, a=Depends(A)):
        if a["kind"] != ROOT or not a["is_admin"]:
            raise HTTPException(403, "Só o administrador lança créditos")
        if body.qty == 0 or (await balance(ROOT))[body.plan] + body.qty < 0:
            raise HTTPException(400, "Quantidade inválida")
        await give(ROOT, body.plan, body.qty)
        await _log(a, "Créditos recebidos", f"Lançamento manual {body.qty:+d} {PLAN_LABEL[body.plan]}", kind="credit_in", plan=body.plan, credits=body.qty)
        return {"ok": True}

    # notifications
    @r.get("/notifications")
    async def list_notifications(a=Depends(A)):
        return [_out(d) for d in await db.lb_notifications.find(await _q(a)).sort("at", -1).to_list(200)]

    @r.post("/notifications")
    async def send_notification(body: NotifyIn, a=Depends(A)):
        if body.target != "all":
            if not body.target_id:
                raise HTTPException(400, "Escolha o destino")
            await _own(db.lb_devices if body.target == "device" else db.lb_layouts, a, body.target_id)
        d = {"_id": new_id(), **body.model_dump(), "owner": a["id"], "by": a["name"], "at": now_iso()}
        await db.lb_notifications.insert_one(d)
        await _log(a, "Notificação", f"{body.subject} → {({'all': 'todos', 'layout': 'layout', 'device': 'cliente'})[body.target]}")
        return _out(d)

    @r.delete("/notifications/{nid}")
    async def del_notification(nid: str, a=Depends(A)):
        await _own(db.lb_notifications, a, nid)
        await db.lb_notifications.delete_one({"_id": nid})
        return {"ok": True}

    # logs
    @r.get("/logs")
    async def logs(kind: str = "", by: str = "", plan: str = "", page: int = 1, a=Depends(A)):
        days = 365 if kind == "credit_in" else 90
        f = await _q(a, {"at": {"$gte": (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()}})
        if a["kind"] != ROOT:
            f["owner"] = a["id"]
        if kind:
            f["kind"] = kind
        if by:
            f["by"] = {"$regex": re.escape(by), "$options": "i"}
        if plan in PLAN_DAYS:
            f["plan"] = plan
        total = await db.lb_logs.count_documents(f)
        docs = await db.lb_logs.find(f).sort("at", -1).skip(max(0, page - 1) * 20).limit(20).to_list(20)
        return {"items": [_out(d) for d in docs], "total": total, "page": page, "pages": max(1, -(-total // 20))}

    # summary
    @r.get("/summary")
    async def summary(a=Depends(A)):
        f = await _q(a)
        devs = await db.lb_devices.find(f, {"expires_at": 1, "license_until": 1, "blocked": 1, "keep_unlocked": 1, "gestao_client_id": 1}).to_list(20000)
        states = [await device_state(d) for d in devs]
        soon = _plus(_today(), 5)
        s = await scope(a)
        return {"balance": await balance(a["id"]), "devices": len(devs), "active": states.count("active"), "expired": states.count("expired"),
                "blocked": states.count("blocked"), "expiring": sum(1 for d, st in zip(devs, states) if st == "active" and d["expires_at"] <= soon),
                "resellers": await db.lb_resellers.count_documents({} if s is None else {"parent": {"$in": s}}),
                "layouts": await db.lb_layouts.count_documents({"owner": a["id"]}), "apps": await db.lb_items.count_documents({"kind": "app", "owner": a["id"]}),
                "limits": (await admin_cfg())["limits"], "company_id": CURRENT_COMPANY.get(),
                "branding_until": (await balance(a["id"])).get("credits_until")}

    # settings of each panel (own Mercado Pago / Asaas, profile, notices, branding)
    @r.get("/settings")
    async def get_settings(a=Depends(A)):
        s = await owner_settings(a["id"])
        b = s["billing"]
        s["billing"] = {**b, "mp_token": _mask(b.get("mp_token", "")), "asaas_key": _mask(b.get("asaas_key", ""))}
        return s

    @r.put("/settings")
    async def save_settings(body: dict, a=Depends(A)):
        cur = await owner_settings(a["id"])
        new = {}
        for sec, defaults in SETTINGS_DEFAULTS.items():
            vals = body.get(sec) or {}
            new[sec] = {k: (vals[k] if k in vals and isinstance(vals[k], type(dv)) or (dv is None and k in vals) else cur[sec][k]) for k, dv in defaults.items()}
        if new["profile"]["pix_type"] not in ("", "cpf", "cnpj", "email", "random", "phone"):
            new["profile"]["pix_type"] = cur["profile"]["pix_type"]
        pw = str(body.get("new_password") or "")
        if pw:  # resellers change their own login password here
            if a["kind"] == ROOT:
                raise HTTPException(400, "A senha do painel principal é a do Pulse Zoom")
            if not 5 <= len(pw) <= 80:
                raise HTTPException(400, "A nova senha precisa ter de 5 a 80 caracteres")
            await db.lb_resellers.update_one({"_id": a["id"]}, {"$set": {"pw_hash": bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()}})
            await _log(a, "Configurações", "Alterou a própria senha")
        if new["billing"]["tv_mode"] not in ("auto", "pix_key", "both"):
            new["billing"]["tv_mode"] = cur["billing"]["tv_mode"]
        for k in ("mp_token", "asaas_key"):  # masked values come back unchanged
            v = (body.get("billing") or {}).get(k)
            new["billing"][k] = cur["billing"][k] if not isinstance(v, str) or "••••" in v else v.strip()[:300]
        await db.lb_settings.update_one({"_id": f"s_{a['id']}"}, {"$set": new}, upsert=True)
        await _log(a, "Configurações", "Alterou as configurações")
        return await get_settings(a)

    @r.get("/android-project")
    async def android_project(a=Depends(A)):
        """The TV Box app source (Android Studio project), zipped on the fly."""
        import io
        import zipfile
        from pathlib import Path
        root = Path(__file__).parent / "launcher_android"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for f in root.rglob("*"):
                if f.is_file():
                    z.write(f, f"PulseZoomLauncher/{f.relative_to(root)}")
        buf.seek(0)
        return StreamingResponse(buf, media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="PulseZoomLauncher-android.zip"'})

    @r.get("/admin")
    async def get_admin(a=Depends(A)):
        if a["kind"] != ROOT or not a["is_admin"]:
            raise HTTPException(403, "Só o administrador")
        return await admin_cfg()

    @r.put("/admin")
    async def save_admin(body: dict, a=Depends(A)):
        if a["kind"] != ROOT or not a["is_admin"]:
            raise HTTPException(403, "Só o administrador")
        cur = await admin_cfg()
        new = {"limits": {k: max(1, min(500, _int((body.get("limits") or {}).get(k, cur["limits"][k])))) for k in ("layouts", "apps")},
               "prices": {k: max(0, _int((body.get("prices") or {}).get(k, cur["prices"][k]))) for k in PLAN_DAYS},
               "credit_days": max(1, min(3650, _int(body.get("credit_days", cur["credit_days"])))),
               "terms": str(body.get("terms", cur["terms"]) or "")[:20000],
               "keymap": [{"key": str(k.get("key"))[:20], "package": str(k.get("package") or "")[:200], "action": str(k.get("action") or "app")[:20]}
                          for k in (body.get("keymap") if isinstance(body.get("keymap"), list) else cur["keymap"])[:12] if isinstance(k, dict) and k.get("key")],
               "trial_enabled": bool(body.get("trial_enabled", cur["trial_enabled"])), "trial_hours": max(1, min(720, _int(body.get("trial_hours", cur["trial_hours"])))),
               "branding_until": str(body.get("branding_until", cur["branding_until"]) or "")[:10] if re.fullmatch(r"(\d{4}-\d{2}-\d{2})?", str(body.get("branding_until", cur["branding_until"]) or "")[:10]) else cur["branding_until"], "buy_enabled": bool(body.get("buy_enabled", cur["buy_enabled"])),
               "buy_asaas": bool(body.get("buy_asaas", cur["buy_asaas"])), "launcher": await _launcher_cfg(body.get("launcher"), cur["launcher"]),
               "download": {k: str((body.get("download") or {}).get(k, cur["download"][k]))[:500] for k in ADMIN_DEFAULTS["download"]},
               "tutorials": [{"title": str(t.get("title", ""))[:100], "url": str(t.get("url", ""))[:500], "topic": str(t.get("topic", ""))[:60]}
                             for t in (body.get("tutorials") or cur["tutorials"])[:100] if isinstance(t, dict) and t.get("url")]}
        await db.lb_admin.update_one({"_id": "cfg"}, {"$set": new}, upsert=True)
        return new


# ---------------- actors ----------------
def router(approved_user) -> APIRouter:
    async def root_actor(user=Depends(approved_user)) -> dict:
        return {"kind": ROOT, "id": ROOT, "name": user.get("name") or user.get("email") or "Painel", "is_admin": user.get("role") == "admin"}

    async def reseller_actor(x_lb_token: str = Header("")) -> dict:
        try:
            c = jwt.decode(x_lb_token, await _secret(), algorithms=["HS256"])
        except jwt.PyJWTError:
            raise HTTPException(401, "Entre de novo no painel da revenda")
        CURRENT_COMPANY.set(c["cid"])
        rv = await db.lb_resellers.find_one({"_id": c["rid"]})
        if not rv or rv.get("blocked"):
            raise HTTPException(401, "Revenda bloqueada ou removida")
        return {"kind": "reseller", "id": rv["_id"], "name": rv["name"], "is_admin": False}

    main = APIRouter(prefix="/launcher")
    res = APIRouter(prefix="/launcher-r")
    _build(main, root_actor)
    _build(res, reseller_actor)
    attempts: dict = {}
    used_captchas: dict = {}

    def _prune() -> None:
        now = time.time()
        for k in [k for k, v in attempts.items() if not v or v[-1] < now - 600]:
            attempts.pop(k, None)
        for k in [k for k, exp in used_captchas.items() if exp < now]:
            used_captchas.pop(k, None)

    @res.post("/login")
    async def reseller_login(body: LoginIn, request: Request):
        _prune()
        ip = _ip(request)
        user_key = f"u:{body.company}:{body.username.strip().lower()}"
        hits = [t for t in attempts.get(ip, []) if t > time.time() - 600]
        if len(hits) >= 10 or len([t for t in attempts.get(user_key, []) if t > time.time() - 600]) >= 10:
            raise HTTPException(429, "Muitas tentativas. Aguarde 10 minutos.")
        CURRENT_COMPANY.set(body.company)
        rv = await db.lb_resellers.find_one({"username": body.username.strip().lower()})
        if not rv or not bcrypt.checkpw(body.password.encode(), rv["pw_hash"].encode()):
            attempts[ip] = hits + [time.time()]
            attempts[user_key] = attempts.get(user_key, []) + [time.time()]
            raise HTTPException(401, "Login ou senha incorretos")
        if rv.get("blocked"):
            raise HTTPException(403, "Revenda bloqueada. Fale com quem criou sua conta.")
        token = jwt.encode({"rid": rv["_id"], "cid": body.company, "exp": int(time.time()) + 30 * 86400}, await _secret(), algorithm="HS256")
        await _log({"id": rv["_id"], "name": rv["name"]}, "Login", "Entrou no painel")
        return {"token": token, "name": rv["name"]}

    # ---------------- public: the TV and the download page ----------------
    async def _public(company: str):
        CURRENT_COMPANY.set(company)
        if company != "company_1" and not await db.companies.find_one({"_id": company}, {"_id": 1}):
            raise HTTPException(404, "Painel não encontrado")

    @main.get("/{company}/img/{file_id}")
    async def public_file(company: str, file_id: str):
        await _public(company)
        rec = await db.files.find_one({"_id": file_id, "purpose": "launcher", "is_deleted": False})
        if not rec:
            raise HTTPException(404, "Arquivo não encontrado")
        resp = await asyncio.to_thread(open_stream, rec["storage_path"])
        headers = {"Cache-Control": "public, max-age=86400"}
        if rec["content_type"] == "application/vnd.android.package-archive":
            headers["Content-Disposition"] = f'attachment; filename="{rec.get("filename") or "app.apk"}"'
        return StreamingResponse(resp.iter_content(chunk_size=256 * 1024), media_type=rec["content_type"], headers=headers)

    @main.get("/{company}/device/{code}")
    async def device_config(company: str, code: str, request: Request, portal: bool = False):
        await _public(company)
        c = _norm(code)
        d = await db.lb_devices.find_one({"code": c})
        if not d:
            if 3 <= len(c) <= 40 and re.fullmatch(r"[A-Z0-9]+", c):  # new boxes waiting to be activated (offered in "Trocar dispositivo")
                await db.lb_waiting.update_one({"_id": c}, {"$set": {"seen_at": now_iso()}}, upsert=True)
            host = request.headers.get("x-forwarded-host") or request.url.netloc
            br = (await owner_settings(ROOT))["branding"]
            cfg = await admin_cfg()
            return {"status": "unknown", "code": c, "message": "Dispositivo não registrado. Informe este código ao seu revendedor.",
                    "brand": {"name": br["name"], "logo": f"https://{host}/api/launcher/{company}/img/{br['logo_file_id']}" if br["logo_file_id"] else None},
                    "trial": {"available": cfg["trial_enabled"] and not await db.lb_trials.find_one({"_id": c}), "hours": cfg["trial_hours"]}}
        if not portal:  # the client portal reads the same data without marking the TV online
            await db.lb_devices.update_one({"_id": d["_id"]}, {"$set": {"last_seen": now_iso()}})
        state = await device_state(d)
        host = request.headers.get("x-forwarded-host") or request.url.netloc
        base = f"https://{host}/api/launcher/{company}/img/"
        img = lambda fid: base + fid if fid else None  # noqa: E731
        owner = d.get("owner", ROOT)
        st = await owner_settings(owner)
        rv = await db.lb_resellers.find_one({"_id": owner}, {"name": 1, "phone": 1}) if owner != ROOT else None
        plan = await db.lb_plans.find_one({"_id": d.get("plan_id")}) if d.get("plan_id") else None
        bill = st["billing"]
        days_left = (date.fromisoformat(d["expires_at"]) - date.fromisoformat(_today())).days if d.get("expires_at") else None
        out = {"status": state, "code": d["code"], "name": d.get("name", ""), "expires_at": d.get("expires_at"), "days_left": days_left,
               "trial_until": d.get("trial_until") if d.get("trial") else None,
               "reload_at": d.get("reload_at"), "no_cache": (d.get("no_cache_until") or "") > now_iso(),
               "passwords_off": (d.get("pw_off_until") or "") > now_iso(), "wifi_lock": d.get("wifi_lock", False), "allow_datetime": d.get("allow_datetime", False),
               "plan": plan and {"name": plan["name"], "price_cents": plan["price_cents"], "days": plan["days"]},
               "seller": {"name": st["profile"]["store"] or (rv or {}).get("name") or st["branding"]["name"], "phone": st["profile"]["phone"] or (rv or {}).get("phone", ""),
                          "pix": st["profile"]["pix"], "hours": st["profile"]["hours"]},
               "can_pay": bool(plan and plan["price_cents"] > 0 and bill["tv_mode"] != "pix_key" and ((bill["mp_on"] and bill["mp_token"]) or (bill["asaas_on"] and bill["asaas_key"]))),
               "pix_static": ({"key": st["profile"]["pix"], "amount_cents": plan["price_cents"],
                               "payload": pix_payload(st["profile"]["pix"], st["profile"]["store"] or st["branding"]["name"], st["profile"]["city"], plan["price_cents"], d["code"], st["profile"].get("pix_type", ""))}
                              if plan and plan["price_cents"] > 0 and bill["tv_mode"] in ("pix_key", "both") and st["profile"]["pix"] else None),
               "brand": {"name": st["branding"]["name"], "logo": img(st["branding"]["logo_file_id"]), "color": st["branding"]["color"]}}
        lay = await db.lb_layouts.find_one({"_id": d.get("layout_id")}) or {}
        ids = [*lay.get("banner_ids", []), *lay.get("app_ids", []), *lay.get("main_ids", []), lay.get("background_id")]
        items = {i["_id"]: i for i in await db.lb_items.find({"_id": {"$in": [x for x in ids if x]}}).to_list(300)}
        sub = [x for i in items.values() if i["kind"] in ("drawer", "bgpack") for x in i.get("item_ids", [])]
        if sub:
            items.update({i["_id"]: i for i in await db.lb_items.find({"_id": {"$in": sub}}).to_list(300)})
        released = set(lay.get("release_ids", []))
        required = set(lay.get("required_ids", []))

        def one(i: dict) -> dict:
            return {"id": i["_id"], "kind": i["kind"], "name": i["name"], "icon": img(i.get("file_id")), "package": i.get("package", ""),
                    "version": i.get("version", ""), "version_code": i.get("version_code", 0), "apk": img(i.get("apk_file_id")), "link": i.get("link", ""), "uninstall_old": i.get("uninstall_old", False),
                    "released": i["_id"] in released, "required": i["_id"] in required, "items": [one(items[x]) for x in i.get("item_ids", []) if x in items and items[x].get("active", True)] if i["kind"] == "drawer" else None}
        pick = lambda xs: [one(items[x]) for x in xs if x in items and items[x].get("active", True)]  # noqa: E731
        theme = await db.lb_themes.find_one({"_id": lay.get("theme_id")}) if lay.get("theme_id") else None
        theme = theme or await db.lb_themes.find_one({"owner": owner, "default": True}) or {}
        bg = items.get(lay.get("background_id")) or {}
        pack = [img(items[x].get("file_id")) for x in bg.get("item_ids", []) if x in items and items[x].get("file_id")] if bg.get("kind") == "bgpack" else []
        out["keymap"] = (await admin_cfg())["keymap"]
        out["layout"] = {"backgrounds": pack,"name": lay.get("name"), "logo": img(lay.get("logo_file_id")) or out["brand"]["logo"], "background": img(bg.get("file_id")),
                         "message": lay.get("message", ""), "logo_pos": lay.get("logo_pos", "left"), "icon_size": lay.get("icon_size", "md"),
                         "clock_size": lay.get("clock_size", "md"), "banner_pos": lay.get("banner_pos", "top"),
                         "banners": pick(lay.get("banner_ids", [])), "main": pick(lay.get("main_ids", [])), "apps": pick(lay.get("app_ids", [])),
                         "theme": {k: theme.get(k, v) for k, v in ThemeIn(name="x").model_dump().items() if k not in ("name", "default")}}
        if state != "active" and d.get("block_apps", True):
            out["layout"]["main"] = [x for x in out["layout"]["main"] if x["released"]]
            out["layout"]["apps"] = [x for x in out["layout"]["apps"] if x["released"]]
        out["message"] = {"expired": "Sua ativação expirou. Faça o pagamento para liberar.", "blocked": "Dispositivo bloqueado. Fale com seu revendedor.",
                          "inactive": "Dispositivo ainda não ativado. Fale com seu revendedor."}.get(state, "")
        notes = [_out(n) for n in await db.lb_notifications.find({"$or": [{"target": "all", "owner": owner}, {"target": "device", "target_id": d["_id"]},
                                                                        {"target": "layout", "target_id": d.get("layout_id") or "-"}]}).sort("at", -1).to_list(30)]
        for n in notes:
            n["file"] = img(n.get("file_id"))
        if days_left is not None and 0 <= days_left <= 15:
            notes.insert(0, {"id": "expiring", "subject": "Seu plano está perto de vencer", "text": f"Faltam {days_left} dia(s) para o vencimento.", "at": now_iso()})
        out["notifications"] = notes
        return out

    async def _ext(company: str, key: str):
        import hashlib
        await _public(company)
        now = time.time()
        hits = [t for t in CLIENT_TRIES.get(f"ext:{company}", []) if t > now - 60]
        if len(hits) >= 120:
            raise HTTPException(429, "Limite de 120 chamadas por minuto")
        CLIENT_TRIES[f"ext:{company}"] = hits + [now]
        if not key or not await db.lb_api_keys.find_one({"hash": hashlib.sha256(key.encode()).hexdigest(), "revoked": {"$ne": True}}, {"_id": 1}):
            raise HTTPException(401, "Chave da API inválida ou revogada")

    @main.get("/{company}/ext/devices/{code}")
    async def ext_status(company: str, code: str, x_api_key: str = Header("")):
        """API externa: situação de um dispositivo."""
        await _ext(company, x_api_key)
        d = await db.lb_devices.find_one({"code": _norm(code)})
        if not d:
            raise HTTPException(404, "Dispositivo não registrado")
        return {"code": d["code"], "name": d.get("name", ""), "status": await device_state(d), "expires_at": d.get("expires_at"), "license_until": d.get("license_until")}

    @main.post("/{company}/ext/devices/{code}/renew")
    async def ext_renew(company: str, code: str, body: dict, x_api_key: str = Header("")):
        """API externa: renova pelo plano informado (plan_id) ou pelo plano do cliente, somando os dias na validade."""
        await _ext(company, x_api_key)
        d = await db.lb_devices.find_one({"code": _norm(code)})
        if not d:
            raise HTTPException(404, "Dispositivo não registrado")
        plan = await db.lb_plans.find_one({"_id": body.get("plan_id") or d.get("plan_id")})
        if not plan:
            raise HTTPException(400, "Plano não encontrado")
        exp = await confirm_payment(d, plan, d.get("owner", ROOT), "manual", plan["price_cents"], "API externa")
        await _log({"id": ROOT, "name": "API externa"}, "Pagamento", f"Renovou {d['code']} ({plan['name']}) pela API", device=d["code"], device_id=d["_id"])
        return {"ok": True, "expires_at": exp}

    @main.get("/{company}/terms")
    async def terms(company: str):
        await _public(company)
        return {"terms": (await admin_cfg())["terms"], "brand": (await owner_settings(ROOT))["branding"]["name"]}

    @main.post("/{company}/client/login")
    async def client_login(company: str, body: dict):
        """Login do cliente: código do aparelho + senha definida pela revenda no cadastro."""
        await _public(company)
        k = f"{company}:{_norm(str(body.get('code') or ''))}"
        hits = [t for t in CLIENT_TRIES.get(k, []) if t > time.time() - 600]
        if len(hits) >= 8:
            raise HTTPException(429, "Muitas tentativas. Aguarde 10 minutos.")
        d = await db.lb_devices.find_one({"code": _norm(str(body.get("code") or ""))})
        pw = str(body.get("password") or "")
        if not d or not d.get("client_pw_hash") or not bcrypt.checkpw(pw.encode(), d["client_pw_hash"].encode()):
            CLIENT_TRIES[k] = hits + [time.time()]
            raise HTTPException(401, "Código ou senha incorretos")
        CLIENT_TRIES.pop(k, None)
        return {"token": jwt.encode({"dev": d["_id"], "cid": company, "exp": int(time.time()) + 7 * 86400}, await _secret(), algorithm="HS256"), "code": d["code"]}

    @main.get("/{company}/client/me")
    async def client_me(company: str, x_lb_client: str = Header("")):
        try:
            c = jwt.decode(x_lb_client, await _secret(), algorithms=["HS256"])
        except jwt.PyJWTError:
            raise HTTPException(401, "Entre novamente")
        if c.get("cid") != company or not c.get("dev"):
            raise HTTPException(401, "Entre novamente")
        d = await db.lb_devices.find_one({"_id": c["dev"]})
        if not d:
            raise HTTPException(401, "Entre novamente")
        plan = await db.lb_plans.find_one({"_id": d.get("plan_id")}) if d.get("plan_id") else None
        hist = await db.lb_payments.find({"device_id": d["_id"], "status": "paid"}).sort("paid_at", -1).limit(10).to_list(10)
        return {"code": d["code"], "name": d.get("name", ""), "status": await device_state(d), "expires_at": d.get("expires_at"),
                "plan": plan and {"name": plan["name"], "price_cents": plan["price_cents"], "days": plan["days"]},
                "payments": [{"amount": p["amount"], "paid_at": p.get("paid_at"), "provider": p["provider"]} for p in hist]}

    @main.post("/{company}/device/{code}/trial")
    async def device_trial(company: str, code: str):
        """'Liberar teste' on the blue screen: one free test per device ID, no credit, shows up in the panel as TESTE."""
        await _public(company)
        c = _norm(code)
        cfg = await admin_cfg()
        if not cfg["trial_enabled"]:
            raise HTTPException(400, "Teste desativado. Fale com o seu revendedor.")
        if len(c) < 3 or not re.fullmatch(r"[A-Z0-9]+", c):
            raise HTTPException(400, "Código do dispositivo inválido")
        if await db.lb_devices.find_one({"code": c}, {"_id": 1}):
            raise HTTPException(400, "Este dispositivo já está cadastrado")
        try:
            await db.lb_trials.insert_one({"_id": c, "at": now_iso()})
        except Exception:
            raise HTTPException(400, "O teste deste dispositivo já foi usado. Fale com o seu revendedor para ativar.")
        end = datetime.now(timezone.utc) + timedelta(hours=cfg["trial_hours"])
        until = (end - timedelta(hours=3)).date().isoformat()  # Brazil date of the exact end; trial_until holds the exact time
        lay = (await db.lb_layouts.find_one({"owner": ROOT, "name": {"$regex": "^padr[aã]o$", "$options": "i"}})
               or await db.lb_layouts.find_one({"owner": ROOT}, sort=[("created_at", 1)]))
        d = {"_id": new_id(), "code": c, "name": f"Teste {c}", "whatsapp": "", "cpf": "", "layout_id": lay and lay["_id"], "plan_id": None, "owner": ROOT,
             "blocked": False, "trial": True, "trial_until": end.isoformat(), "created_at": now_iso(), "license_until": until, "expires_at": until, "block_apps": True}
        await db.lb_devices.insert_one(d)
        await db.lb_waiting.update_one({"_id": c}, {"$set": {"used_at": now_iso()}})
        await _log({"id": ROOT, "name": "Tela da TV"}, "Teste", f"Liberou teste de {cfg['trial_hours']} h para {c}", device=c, device_id=d["_id"])
        return {"ok": True, "expires_at": until}

    @main.get("/{company}/launcher-update")
    async def launcher_update(company: str, request: Request):
        """The TV Box app asks for the newest launcher APK published in the panel."""
        await _public(company)
        lc = (await admin_cfg())["launcher"]
        if not lc.get("apk_file_id"):
            return {"version_code": 0, "version": "", "url": None, "notes": ""}
        host = request.headers.get("x-forwarded-host") or request.url.netloc
        return {"version_code": lc["version_code"], "version": lc["version"], "notes": lc["notes"], "updated_at": lc.get("updated_at"),
                "url": f"https://{host}/api/launcher/{company}/img/{lc['apk_file_id']}"}

    @main.post("/{company}/device/{code}/report")
    async def device_report(company: str, code: str, body: dict):
        """What the box runs: launcher version, Android and the installed apps (shown in the panel)."""
        await _public(company)
        num = lambda v: int(v) if isinstance(v, (int, float)) or (isinstance(v, str) and v.isdigit()) else 0  # noqa: E731
        apps = [{"package": str(x.get("package") or "")[:200], "version": str(x.get("version") or "")[:40], "code": num(x.get("code"))}
                for x in (body.get("apps") or [])[:400] if isinstance(x, dict) and x.get("package")]
        box = {"launcher_version": str(body.get("launcher_version") or "")[:40], "launcher_code": num(body.get("launcher_code")),
               "android": str(body.get("android") or "")[:20], "sdk": num(body.get("sdk")), "model": str(body.get("model") or "")[:80],
               "apps": apps, "at": now_iso()}
        r = await db.lb_devices.update_one({"code": _norm(code)}, {"$set": {"box": box}})
        if not r.matched_count:
            raise HTTPException(404, "Dispositivo não registrado")
        return {"ok": True}

    @main.post("/{company}/device/{code}/unlock")
    async def unlock(company: str, code: str, body: dict):
        await _public(company)
        d = await db.lb_devices.find_one({"code": _norm(code)}, {"password": 1, "pw_off_until": 1, "code": 1})
        if not d:
            raise HTTPException(404, "Dispositivo não registrado")
        ok = (d.get("pw_off_until") or "") > now_iso() or str(body.get("password") or "") in {d.get("password") or "", default_password(d["code"])} - {""}
        return {"ok": ok}

    async def _pay_provider(owner: str, new_charge: bool = True) -> tuple[str, dict]:
        b = (await owner_settings(owner))["billing"]
        if new_charge and b["tv_mode"] == "pix_key":
            raise HTTPException(400, "Pague pela chave Pix e envie o comprovante ao seu revendedor.")
        if b["mp_on"] and b["mp_token"]:
            return "mp", b
        if b["asaas_on"] and b["asaas_key"]:
            return "asaas", b
        raise HTTPException(400, "Pagamento automático não configurado. Fale com seu revendedor.")

    @main.post("/{company}/device/{code}/pay")
    async def device_pay(company: str, code: str):
        """QR Code Pix for the client's plan, charged on the seller's own Mercado Pago or Asaas."""
        await _public(company)
        d = await db.lb_devices.find_one({"code": _norm(code)})
        if not d:
            raise HTTPException(404, "Dispositivo não registrado")
        plan = d.get("plan_id") and await db.lb_plans.find_one({"_id": d["plan_id"]})
        if not plan or not plan["price_cents"]:
            raise HTTPException(400, "Plano sem valor. Fale com seu revendedor.")
        prov, b = await _pay_provider(d.get("owner", ROOT))
        pid, amount = new_id(), round(plan["price_cents"] / 100, 2)
        desc = f"{plan['name']} - TV {d['code']}"
        if prov == "mp":
            import saas
            saas.MP_ACCOUNT.set({"token": b["mp_token"], "secret": ""})
            p = await saas.mp_request("POST", "/v1/payments", idem=pid, json={"transaction_amount": amount, "payment_method_id": "pix", "description": desc,
                                                                            "payer": {"email": f"tv-{d['code'].lower()}@pulsezoom.online"}, "external_reference": f"lbd:{pid}"})
            tx = (p.get("point_of_interaction") or {}).get("transaction_data") or {}
            ext, qr, qr64 = str(p["id"]), tx.get("qr_code"), tx.get("qr_code_base64")
        else:
            h = {"access_token": b["asaas_key"], "Content-Type": "application/json"}
            api_url = asaas_url(b["asaas_key"])
            async with httpx.AsyncClient(timeout=20) as c:
                cus = await c.post(f"{api_url}/customers", headers=h, json={"name": d.get("name") or d["code"], "cpfCnpj": "".join(x for x in d.get("cpf", "") if x.isdigit()) or None})
                if cus.is_error:
                    raise HTTPException(400, "O Asaas recusou o cliente (confira o CPF no cadastro do dispositivo)")
                pay = await c.post(f"{api_url}/payments", headers=h, json={"customer": cus.json()["id"], "billingType": "PIX", "value": amount,
                                                                          "dueDate": _today(), "description": desc, "externalReference": f"lbd:{pid}"})
                if pay.is_error:
                    raise HTTPException(400, "O Asaas recusou a cobrança")
                qrr = (await c.get(f"{api_url}/payments/{pay.json()['id']}/pixQrCode", headers=h)).json()
            ext, qr, qr64 = pay.json()["id"], qrr.get("payload"), qrr.get("encodedImage")
        await db.lb_payments.insert_one({"_id": pid, "device_id": d["_id"], "owner": d.get("owner", ROOT), "provider": prov, "ext_id": ext,
                                         "amount": plan["price_cents"], "plan_id": plan["_id"], "status": "pending", "created_at": now_iso()})
        return {"payment_id": pid, "qr_code": qr, "qr_base64": qr64, "amount_cents": plan["price_cents"], "provider": prov}

    async def _webhook_payment(company: str, pid: str):
        p = await db.lb_payments.find_one({"_id": pid}, {"device_id": 1})
        d = p and await db.lb_devices.find_one({"_id": p["device_id"]}, {"code": 1})
        if d:  # the provider is asked again: the webhook body itself is never trusted
            try:
                await device_pay_status(company, d["code"], pid)
            except Exception:
                log.warning("launcher webhook check failed", exc_info=True)

    @main.post("/{company}/pixasaas_notificar")
    async def asaas_webhook(company: str, body: dict):
        """Asaas webhook (API v3): confirms TV payments right away instead of waiting for RECARREGAR."""
        await _public(company)
        ref = str(((body or {}).get("payment") or {}).get("externalReference") or "")
        if ref.startswith("lbd:"):
            await _webhook_payment(company, ref[4:])
        return {"ok": True}

    @main.post("/{company}/mp_notificar")
    async def mp_webhook(company: str, request: Request):
        """Mercado Pago webhook: payment id from the query or the body, then checked with Mercado Pago."""
        await _public(company)
        try:
            body = await request.json()
        except Exception:
            body = {}
        ext = str(request.query_params.get("data.id") or request.query_params.get("id") or ((body or {}).get("data") or {}).get("id") or "")
        p = ext and await db.lb_payments.find_one({"ext_id": {"$in": [ext, int(ext) if ext.isdigit() else ext]}, "provider": "mp"}, {"_id": 1})
        if p:
            await _webhook_payment(company, p["_id"])
        return {"ok": True}

    @main.get("/{company}/device/{code}/pay/{pid}")
    async def device_pay_status(company: str, code: str, pid: str):
        """Called by RECARREGAR: when the provider says paid, the due date moves forward once."""
        await _public(company)
        p = await db.lb_payments.find_one({"_id": pid})
        d = p and await db.lb_devices.find_one({"_id": p["device_id"], "code": _norm(code)})
        if not d:
            raise HTTPException(404, "Pagamento não encontrado")
        if p["status"] == "pending":
            b = (await owner_settings(p["owner"]))["billing"]  # a pending charge is still checked after the seller changes the payment mode
            paid = False
            if p["provider"] == "mp":
                import saas
                saas.MP_ACCOUNT.set({"token": b["mp_token"], "secret": ""})
                paid = (await saas.mp_request("GET", f"/v1/payments/{p['ext_id']}")).get("status") == "approved"
            else:
                api_url = asaas_url(b["asaas_key"])
                async with httpx.AsyncClient(timeout=20) as c:
                    paid = (await c.get(f"{api_url}/payments/{p['ext_id']}", headers={"access_token": b["asaas_key"]})).json().get("status") in ("RECEIVED", "CONFIRMED")
            if paid and (await db.lb_payments.update_one({"_id": pid, "status": "pending"}, {"$set": {"status": "paid", "paid_at": now_iso()}})).modified_count:
                plan = await db.lb_plans.find_one({"_id": p["plan_id"]}) or {"_id": p["plan_id"], "days": 30}
                exp = await confirm_payment(d, plan, p["owner"], p["provider"], p["amount"], "Pagamento automático")
                who = {"id": p["owner"], "name": "Pagamento automático"}
                await _log(who, "Pagamento", f"{d['code']} pagou R$ {p['amount'] / 100:.2f} ({'Mercado Pago' if p['provider'] == 'mp' else 'Asaas'}) · vence {exp[8:10]}/{exp[5:7]}/{exp[:4]}".replace(".", ","),
                           device=d["code"])
                p["status"] = "paid"
        return {"status": p["status"]}

    @main.get("/{company}/download")
    async def download_info(company: str):
        await _public(company)
        cfg = await admin_cfg()
        a = secrets.randbelow(9) + 1, secrets.randbelow(9) + 1
        tok = jwt.encode({"s": sum(a), "n": new_id(), "exp": int(time.time()) + 600}, await _secret(), algorithm="HS256")
        return {"download": cfg["download"], "tutorials": cfg["tutorials"], "captcha": {"a": a[0], "b": a[1], "token": tok}}

    @main.post("/{company}/default-password")
    async def lookup_password(company: str, body: PwLookupIn, request: Request):
        await _public(company)
        _prune()
        ip = _ip(request)
        hits = [t for t in attempts.get("pw" + ip, []) if t > time.time() - 600]
        if len(hits) >= 5:
            raise HTTPException(429, "Muitas consultas. Aguarde 10 minutos.")
        attempts["pw" + ip] = hits + [time.time()]
        try:
            c = jwt.decode(body.token, await _secret(), algorithms=["HS256"])
        except jwt.PyJWTError:
            raise HTTPException(400, "Conta expirada. Toque em Nova Soma.")
        if c.get("n") in used_captchas:
            raise HTTPException(400, "Conta já usada. Toque em Nova Soma.")
        used_captchas[c.get("n")] = c["exp"]
        if body.a + body.b != c["s"] or body.answer != c["s"]:
            raise HTTPException(400, "Resultado da soma incorreto")
        if not _norm(body.prefix) or len(_norm(body.prefix)) != 3:
            raise HTTPException(400, "Digite os 3 primeiros caracteres do ID")
        return {"password": default_password(body.prefix)}

    return main, res


async def charge_reminders_loop() -> None:
    """Daily: WhatsApp to clients whose TV plan ends tomorrow (when the seller left the notice on)."""
    while True:
        await asyncio.sleep(3600)
        if datetime.now(timezone.utc).hour != 12:  # 9h in Brasília
            continue
        try:
            cids = {d.get("company_id") or "company_1" async for d in raw_db.lb_devices.find({}, {"company_id": 1})}
            for cid in cids:
                CURRENT_COMPANY.set(cid)
                tomorrow = _plus(_today(), 1)
                async for d in db.lb_devices.find({"expires_at": tomorrow, "whatsapp": {"$ne": ""}, "reminded": {"$ne": tomorrow}}):
                    st = await owner_settings(d.get("owner", ROOT))
                    if not st["notices"]["charge24"]:
                        continue
                    await db.lb_devices.update_one({"_id": d["_id"]}, {"$set": {"reminded": tomorrow}})
                    await whatsapp(d["whatsapp"], d.get("name") or d["code"], f"📺 Olá! O plano da sua TV ({d['code']}) vence amanhã. "
                                   f"Pague pelo QR Code na própria TV ou fale com {st['profile']['store'] or 'seu revendedor'}" + (f" (Pix: {st['profile']['pix']})" if st['profile']['pix'] else "") + ".")
        except Exception:
            log.exception("launcher reminders")
