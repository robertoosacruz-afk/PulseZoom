"""Pulse Zoom online (SaaS) — Fase 1: sales sign-up + Mercado Pago subscription (R$ 50/mês, 15 dias grátis)."""
import hashlib
import hmac
import logging
import os
import re
import time
from html import escape
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field

from core import db, new_id, now_iso

log = logging.getLogger("saas")
MP = "https://api.mercadopago.com"
PRICE = 50.00
TRIAL_DAYS = 15
# Mercado Pago status -> company access
ALERT_HOOK = None  # set by server.py: sends a WhatsApp to the owner (Avisos da revenda)


async def _alert(c: dict, kind: str) -> None:
    """One WhatsApp per company and event kind per day (new subscription, failed payment, suspension)."""
    day = now_iso()[:10]
    if not ALERT_HOOK or not (await db.companies.update_one({"_id": c["_id"], f"alerts.{kind}": {"$ne": day}}, {"$set": {f"alerts.{kind}": day}})).modified_count:
        return
    try:
        await ALERT_HOOK(c, kind)
    except Exception:
        log.exception("company alert %s", kind)


STATUS_MAP = {"authorized": "active", "pending": "pending_payment", "paused": "suspended", "cancelled": "cancelled"}


class SignupIn(BaseModel):
    company: str = Field(min_length=2, max_length=120)
    document: str = Field("", max_length=20)
    owner_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(min_length=8, max_length=20)
    city: str = Field("", max_length=80)


def _company_out(c: dict) -> dict:
    return {"id": c["_id"], **{k: c.get(k) for k in ("company", "document", "owner_name", "email", "phone", "city", "status",
                                                      "trial_ends_at", "mp_status", "last_payment_at", "last_payment_status", "created_at")}}


async def mp_request(method: str, path: str, **kw) -> dict:
    token = os.environ.get("MP_ACCESS_TOKEN")
    if not token:
        raise HTTPException(503, "Pagamento ainda não configurado. Tente novamente mais tarde.")
    async with httpx.AsyncClient(base_url=MP, timeout=15.0) as c:
        r = await c.request(method, path, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"}, **kw)
    if r.status_code in (401, 403):
        log.error("mercado pago auth error %s on %s", r.status_code, path)
        raise HTTPException(424, "Pagamento indisponível no momento (credencial do Mercado Pago inválida).")
    if r.status_code == 400:
        log.error("mercado pago 400 on %s: %s", path, r.text[:300])
        raise HTTPException(400, "O Mercado Pago recusou o cadastro. Confira se o e-mail está correto e tente de novo.")
    if r.is_error:
        log.error("mercado pago error %s on %s: %s", r.status_code, path, r.text[:300])
        raise HTTPException(424, "Não foi possível falar com o Mercado Pago. Tente de novo.")
    return r.json()


def valid_signature(signature: str, request_id: str, data_id: str) -> bool:
    secret = os.environ.get("MP_WEBHOOK_SECRET")
    parts = dict(p.strip().split("=", 1) for p in (signature or "").split(",") if "=" in p)
    ts, received = parts.get("ts"), parts.get("v1")
    if not (secret and ts and received and request_id and data_id):
        return False
    try:
        t = int(ts) / (1000 if len(ts) > 11 else 1)  # MP sends seconds or milliseconds
    except ValueError:
        return False
    if abs(time.time() - t) > 600:
        return False
    manifest = f"id:{data_id.lower() if data_id.isalnum() else data_id};request-id:{request_id};ts:{ts};"
    return hmac.compare_digest(hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest(), received)


async def _apply(c: dict, patch: dict) -> None:
    """A status change only applies if nobody changed the company meanwhile (owner suspension or cancel always wins)."""
    if "status" in patch:
        res = await db.companies.update_one({"_id": c["_id"], "status": c.get("status"), "admin_suspended": {"$ne": True}}, {"$set": patch})
        if res.matched_count:
            return
        patch = {k: v for k, v in patch.items() if k != "status"}
    await db.companies.update_one({"_id": c["_id"]}, {"$set": patch})


async def sync_subscription(preapproval_id: str) -> None:
    sub = await mp_request("GET", f"/preapproval/{preapproval_id}")
    cid = sub.get("external_reference")
    c = await db.companies.find_one({"_id": cid}) if cid else None
    if not c:
        return
    mp_status = sub.get("status")
    status = STATUS_MAP.get(mp_status, c.get("status"))
    if status == "active" and c.get("trial_ends_at", "") > now_iso() and not c.get("last_payment_at"):
        status = "trial"
    if c.get("admin_suspended") or c.get("status") == "cancelled":  # the owner's decision wins over the provider's status
        status = c.get("status")
    await _apply(c, {"mp_status": mp_status, "status": status, "mp_preapproval_id": preapproval_id, "updated_at": now_iso()})
    if status in ("trial", "active") and c.get("status") == "pending_payment":
        await _alert(c, "new")
        await send_welcome(c)
    elif status in ("suspended", "cancelled") and c.get("status") not in ("suspended", "cancelled"):
        await _alert({**c, "status": status}, "suspended")


async def sync_payment(payment_id: str, authorized: bool = False) -> None:
    p = await mp_request("GET", f"/authorized_payments/{payment_id}" if authorized else f"/v1/payments/{payment_id}")
    pre = p.get("preapproval_id")
    c = await db.companies.find_one({"mp_preapproval_id": pre}) if pre else None
    if not c and p.get("external_reference"):
        c = await db.companies.find_one({"_id": p["external_reference"]})
    if not c:
        return
    st = p.get("status")
    patch = {"last_payment_status": st, "updated_at": now_iso()}
    if c.get("status") == "cancelled" or c.get("admin_suspended"):
        await db.companies.update_one({"_id": c["_id"]}, {"$set": patch})
        return
    if st in ("approved", "processed"):
        patch.update(last_payment_at=now_iso(), status="active")
    elif st in ("rejected", "cancelled", "refunded", "charged_back") and c.get("trial_ends_at", "") < now_iso():
        patch["status"] = "suspended"
    await _apply(c, patch)
    if st in ("rejected", "cancelled", "refunded", "charged_back"):
        await _alert({**c, "last_payment_status": st}, "payment_failed")


async def _process(topic: str, data_id: str, event_id: str) -> bool:
    try:
        if topic in ("subscription_preapproval", "preapproval"):
            await sync_subscription(data_id)
        elif topic == "subscription_authorized_payment":
            await sync_payment(data_id, authorized=True)
        elif topic == "payment":
            await sync_payment(data_id)
        await db.mp_events.update_one({"_id": event_id}, {"$set": {"processed_at": now_iso()}})
        return True
    except Exception:
        log.exception("mercado pago webhook %s %s", topic, data_id)
        await db.mp_events.update_one({"_id": event_id}, {"$set": {"failed": True}})  # MP's retry processes it again
        return False


def public_router() -> APIRouter:
    r = APIRouter(prefix="/api")

    @r.post("/signup/company")
    async def signup(body: SignupIn):
        email = body.email.lower()
        if await db.companies.find_one({"email": email, "status": {"$in": ["trial", "active", "pending_payment"]}}, {"_id": 1}):
            raise HTTPException(409, "Já existe uma empresa com este e-mail. Fale com o suporte se precisar de ajuda.")
        cid = new_id()
        trial_end = (datetime.now(timezone.utc) + timedelta(days=TRIAL_DAYS)).isoformat()
        doc = {"_id": cid, **body.model_dump(), "email": email, "phone": re.sub(r"\D", "", body.phone), "status": "pending_payment",
               "trial_ends_at": trial_end, "created_at": now_iso()}
        await db.companies.insert_one(doc)
        front = os.environ["FRONTEND_URL"].rstrip("/")
        try:
            sub = await mp_request("POST", "/preapproval", json={
                "reason": "Pulse Zoom - plano mensal", "external_reference": cid, "payer_email": email,
                "auto_recurring": {"frequency": 1, "frequency_type": "months", "transaction_amount": PRICE, "currency_id": "BRL",
                                   "free_trial": {"frequency": TRIAL_DAYS, "frequency_type": "days"}},
                "back_url": f"{front}/assinatura?empresa={cid}", "status": "pending"})
        except Exception as e:  # timeout/network included: the e-mail must stay free for a new try
            await db.companies.update_one({"_id": cid}, {"$set": {"status": "checkout_error"}})
            if isinstance(e, HTTPException):
                raise
            log.exception("mercado pago preapproval")
            raise HTTPException(424, "Não foi possível falar com o Mercado Pago. Tente de novo.")
        await db.companies.update_one({"_id": cid}, {"$set": {"mp_preapproval_id": sub["id"], "mp_status": sub.get("status"), "init_point": sub["init_point"]}})
        return {"id": cid, "init_point": sub["init_point"]}

    @r.get("/signup/company/{cid}")
    async def signup_status(cid: str):
        c = await db.companies.find_one({"_id": cid})
        if not c or c["_id"] == "company_1":
            raise HTTPException(404, "Cadastro não encontrado")
        # the link itself is the access key (random id), so only non-sensitive subscription data is shown
        return {"company": c["company"], "status": c["status"], "trial_ends_at": c.get("trial_ends_at"),
                "last_payment_at": c.get("last_payment_at"), "last_payment_status": c.get("last_payment_status"),
                "checkout_url": c.get("init_point") if c["status"] == "pending_payment" else None,
                "email_hint": re.sub(r"(^.).*(@.*$)", r"\1***\2", c.get("email") or "")}

    @r.post("/webhooks/mercadopago")
    async def mp_webhook(request: Request, background: BackgroundTasks, x_signature: str | None = Header(None),
                         x_request_id: str | None = Header(None)):
        try:
            body = await request.json()
        except Exception:
            body = {}
        data_id = request.query_params.get("data.id") or str((body.get("data") or {}).get("id") or "")
        if not valid_signature(x_signature or "", x_request_id or "", data_id):
            raise HTTPException(401, "invalid signature")
        topic = body.get("type") or request.query_params.get("type") or ""
        event_id = f"{topic}:{data_id}:{x_request_id}"
        try:
            await db.mp_events.insert_one({"_id": event_id, "topic": topic, "data_id": data_id, "received_at": now_iso(), "processed_at": None})
        except Exception:  # already received: only a failed one runs again
            if not (await db.mp_events.update_one({"_id": event_id, "failed": True}, {"$set": {"failed": False}})).modified_count:
                return {"received": True}
        if not await _process(topic, data_id, event_id):
            raise HTTPException(500, "retry later")
        return {"received": True}

    return r


class CompanyAction(BaseModel):
    action: str = Field(pattern="^(suspend|reactivate|cancel)$")


def admin_router(admin_user) -> APIRouter:
    async def platform_admin(user: dict = Depends(admin_user)) -> dict:
        if (user.get("company_id") or "company_1") != "company_1":  # only the Pulse Zoom owner manages subscribers
            raise HTTPException(403, "Apenas o dono da plataforma")
        return user

    r = APIRouter(prefix="/api/admin/companies", dependencies=[Depends(platform_admin)])

    @r.get("")
    async def list_companies():
        docs = await db.companies.find({"status": {"$nin": ["checkout_error", "owner"]}}).sort("created_at", -1).to_list(2000)
        return [_company_out(d) for d in docs]

    @r.post("/{cid}/action")
    async def company_action(cid: str, body: CompanyAction):
        c = await db.companies.find_one({"_id": cid})
        if not c:
            raise HTTPException(404, "Empresa não encontrada")
        if body.action == "cancel" and c.get("mp_preapproval_id"):
            await mp_request("PUT", f"/preapproval/{c['mp_preapproval_id']}", json={"status": "cancelled"})
        status = {"suspend": "suspended", "reactivate": "active", "cancel": "cancelled"}[body.action]
        await db.companies.update_one({"_id": cid}, {"$set": {"status": status, "admin_suspended": body.action == "suspend", "updated_at": now_iso()}})
        return _company_out(await db.companies.find_one({"_id": cid}))

    @r.post("/{cid}/sync")
    async def company_sync(cid: str):
        c = await db.companies.find_one({"_id": cid})
        if not c or not c.get("mp_preapproval_id"):
            raise HTTPException(404, "Empresa sem assinatura")
        await sync_subscription(c["mp_preapproval_id"])
        return _company_out(await db.companies.find_one({"_id": cid}))

    return r


def _trial_email(c: dict, front: str) -> str:
    end = datetime.fromisoformat(c["trial_ends_at"]).astimezone(timezone(timedelta(hours=-3))).strftime("%d/%m/%Y")
    link = f"{front}/assinatura?empresa={escape(c['_id'])}"
    price = f"{PRICE:.2f}".replace(".", ",")
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:24px 0">'
        '<tr><td align="center"><table role="presentation" width="560" cellpadding="0" cellspacing="0" '
        'style="background:#ffffff;border-radius:12px;font-family:Arial,sans-serif;color:#1f2933">'
        '<tr><td style="padding:28px 32px">'
        f'<p style="margin:0 0 12px;font-size:18px;font-weight:bold">Olá, {escape(c.get("owner_name") or "")}!</p>'
        f'<p style="margin:0 0 12px;font-size:15px;line-height:22px">O teste grátis do Pulse Zoom da <strong>{escape(c.get("company") or "")}</strong> '
        f'termina em <strong>{end}</strong>, daqui a 3 dias.</p>'
        f'<p style="margin:0 0 12px;font-size:15px;line-height:22px">Depois disso, a assinatura de R$ {price}'
        ' por mês é cobrada automaticamente no cartão que você cadastrou no Mercado Pago. Não precisa fazer nada para continuar usando.</p>'
        '<p style="margin:0 0 20px;font-size:15px;line-height:22px">Se quiser conferir a assinatura ou trocar o cartão, use o botão abaixo.</p>'
        f'<a href="{link}" style="display:inline-block;background:#10b981;color:#06281d;text-decoration:none;font-weight:bold;'
        'padding:12px 22px;border-radius:8px;font-size:15px">Ver minha assinatura</a>'
        '<p style="margin:24px 0 0;font-size:12px;color:#7b8794">Enviado por Pulse Zoom. Nunca pedimos sua senha ou os dados do cartão por e-mail. '
        'Dúvidas? É só responder este e-mail.</p>'
        '</td></tr></table></td></tr></table>')


async def send_trial_notices() -> int:
    """Once per company: e-mail the owner 3 days before the free trial ends (run by the 15-min cron)."""
    from emailer import send_email
    now = datetime.now(timezone.utc)
    front = os.environ["FRONTEND_URL"].rstrip("/")
    sent = 0
    q = {"status": "trial", "trial_notice_at": None,
         "trial_ends_at": {"$gt": now.isoformat(), "$lte": (now + timedelta(days=3)).isoformat()}}
    for c in await db.companies.find(q).to_list(500):
        # claimed first so two replicas never send it twice
        if not (await db.companies.update_one({"_id": c["_id"], "trial_notice_at": None}, {"$set": {"trial_notice_at": now_iso()}})).modified_count:
            continue
        try:
            await send_email(to=[c["email"]], subject="Seu teste grátis do Pulse Zoom termina em 3 dias",
                             html=_trial_email(c, front), idempotency_key=f"trial-ending-{c['_id']}")
            sent += 1
        except Exception:
            log.exception("trial notice %s", c["_id"])
            await db.companies.update_one({"_id": c["_id"]}, {"$set": {"trial_notice_at": None}})  # next run tries again
    return sent


WELCOME_STEPS = [
    ("Crie seu acesso", "Entre com o mesmo e-mail do cadastro: você já fica como administrador da sua empresa."),
    ("Conecte o WhatsApp", "Em Conexão, gere o QR Code e leia com o WhatsApp do número da empresa."),
    ("Convide a equipe", "Em Equipe, cadastre seus atendentes."),
    ("Traga seus clientes", "Na Gestão, cadastre ou importe sua planilha de clientes."),
    ("Ajuste o atendimento", "Crie respostas rápidas e configure a saudação e o horário."),
]


def _welcome_email(c: dict, front: str) -> str:
    end = datetime.fromisoformat(c["trial_ends_at"]).astimezone(timezone(timedelta(hours=-3))).strftime("%d/%m/%Y")
    steps = "".join(
        f'<tr><td style="padding:6px 0;font-size:15px;line-height:22px"><strong>{i}. {escape(t)}</strong><br>'
        f'<span style="color:#52606d">{escape(d)}</span></td></tr>' for i, (t, d) in enumerate(WELCOME_STEPS, 1))
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:24px 0">'
        '<tr><td align="center"><table role="presentation" width="560" cellpadding="0" cellspacing="0" '
        'style="background:#ffffff;border-radius:12px;font-family:Arial,sans-serif;color:#1f2933">'
        '<tr><td style="padding:28px 32px">'
        f'<p style="margin:0 0 12px;font-size:18px;font-weight:bold">Bem-vindo ao Pulse Zoom, {escape(c.get("owner_name") or "")}!</p>'
        f'<p style="margin:0 0 16px;font-size:15px;line-height:22px">A assinatura da <strong>{escape(c.get("company") or "")}</strong> está ativa. '
        f'Seu teste grátis vai até <strong>{end}</strong>. Veja os primeiros passos:</p>'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{steps}</table>'
        f'<a href="{front}/sign-up" style="display:inline-block;margin-top:20px;background:#10b981;color:#06281d;text-decoration:none;'
        'font-weight:bold;padding:12px 22px;border-radius:8px;font-size:15px">Entrar no meu Pulse Zoom</a>'
        '<p style="margin:24px 0 0;font-size:12px;color:#7b8794">Enviado por Pulse Zoom. Nunca pedimos sua senha ou os dados do cartão por e-mail. '
        'Dúvidas? É só responder este e-mail.</p>'
        '</td></tr></table></td></tr></table>')


async def send_welcome(c: dict) -> None:
    """Once per company, right after the subscription is confirmed."""
    from emailer import send_email
    if not (await db.companies.update_one({"_id": c["_id"], "welcome_email_at": None}, {"$set": {"welcome_email_at": now_iso()}})).modified_count:
        return
    try:
        await send_email(to=[c["email"]], subject="Bem-vindo ao Pulse Zoom: seus primeiros passos",
                         html=_welcome_email(c, os.environ["FRONTEND_URL"].rstrip("/")), idempotency_key=f"welcome-{c['_id']}")
    except Exception:
        log.exception("welcome email %s", c["_id"])
        await db.companies.update_one({"_id": c["_id"]}, {"$set": {"welcome_email_at": None}})
