"""Pulse Zoom online (SaaS) — Fase 1: sales sign-up + Mercado Pago subscription (R$ 50/mês, 15 dias grátis)."""
import asyncio
from contextvars import ContextVar
import hashlib
import math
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

from core import db, new_id, now_iso, raw_db

log = logging.getLogger("saas")
MP = "https://api.mercadopago.com"
MP_ACCOUNT: ContextVar[dict | None] = ContextVar("mp_account", default=None)  # reseller's {token, secret}; None = platform (env)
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
    ref: str = Field("", max_length=64)
    rev: str = Field("", max_length=64)  # reseller's signup link


def _company_out(c: dict) -> dict:
    return {"id": c["_id"], **{k: c.get(k) for k in ("company", "document", "owner_name", "email", "phone", "city", "status",
                                                      "trial_ends_at", "mp_status", "last_payment_at", "last_payment_status", "created_at",
                                                      "referred_by_name", "reseller_id", "reseller_name", "price_cents")},
            "is_reseller": bool((c.get("reseller") or {}).get("enabled")), "reseller_fee_cents": (c.get("reseller") or {}).get("fee_cents", 0),
            "referral_credits": c.get("referral_credits", 0), "referral_given": c.get("referral_given", 0),
            "paid_until": c.get("pix_paid_until"), "can_undo_manual": bool(c.get("manual_pay_prev"))}


async def _reuse_or_create(c: dict) -> str:
    """Reuses the company's pending Mercado Pago subscription; a new one only if the old one can't be used anymore."""
    if c.get("mp_preapproval_id") and c.get("init_point"):
        try:
            sub = await mp_request("GET", f"/preapproval/{c['mp_preapproval_id']}")
        except HTTPException:
            sub = {"status": "pending"}  # unsure: keep the existing link instead of risking a second subscription
        if sub.get("status") == "pending":
            return c["init_point"]
        if sub.get("status") == "authorized":
            raise HTTPException(409, "A assinatura já está ativa. Para trocar o cartão use o botão Atualizar cartão.")
    return await _checkout(c)


async def _cancel_at_mp(preapproval_id: str) -> None:
    """Cancels the subscription unless Mercado Pago already has it cancelled (it refuses to modify a cancelled one)."""
    try:
        sub = await mp_request("GET", f"/preapproval/{preapproval_id}")
    except HTTPException as e:
        raise HTTPException(424, f"Não consegui consultar a assinatura no Mercado Pago ({e.detail}). Nada foi apagado.")
    if sub.get("status") == "cancelled":
        return
    try:
        await mp_request("PUT", f"/preapproval/{preapproval_id}", json={"status": "cancelled"})
    except HTTPException as e:
        again = await mp_request("GET", f"/preapproval/{preapproval_id}")
        if again.get("status") != "cancelled":
            raise HTTPException(424, f"Não consegui cancelar a assinatura no Mercado Pago ({e.detail}). Nada foi apagado.")


def trial_over(c: dict) -> bool:
    """Free trial ended (or the month paid by PIX ran out) and no card is registered in Mercado Pago."""
    if c.get("mp_status") == "authorized":
        return False
    if c.get("status") == "active" and c.get("pix_paid_until"):
        return c["pix_paid_until"] < now_iso()
    return c.get("status") == "trial" and (c.get("trial_ends_at") or "") < now_iso()


PIX_DAYS = 30


async def pix_charge(c: dict) -> dict:
    """One-month PIX payment on the right Mercado Pago account (the reseller's for its companies)."""
    front = os.environ["FRONTEND_URL"].rstrip("/")
    amount = (c["price_cents"] / 100) if c.get("price_cents") else PRICE
    exp = (datetime.now(timezone(timedelta(hours=-3))) + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000-03:00")
    p = await mp_request("POST", "/v1/payments", idem=f"pix-{c['_id']}-{int(time.time() // 60)}", json={
        "transaction_amount": round(amount, 2), "payment_method_id": "pix", "description": f"{c.get('reseller_brand') or 'Pulse Zoom'} - 1 mês",
        "external_reference": c["_id"], "payer": {"email": c["email"]}, "date_of_expiration": exp,
        "notification_url": f"{front}/api/webhooks/mercadopago" + (f"?rev={c['reseller_id']}" if c.get("reseller_id") else "")})
    td = (p.get("point_of_interaction") or {}).get("transaction_data") or {}
    await db.companies.update_one({"_id": c["_id"]}, {"$set": {"pix_last": {"id": str(p["id"]), "at": now_iso()}}})
    return {"payment_id": str(p["id"]), "qr_code": td.get("qr_code"), "qr_code_base64": td.get("qr_code_base64"), "amount_cents": int(round(amount * 100)), "expires_at": exp}


async def _checkout(c: dict) -> str:
    """Mercado Pago subscription for the company; the remaining trial days stay free."""
    secs = (datetime.fromisoformat(c["trial_ends_at"]) - datetime.now(timezone.utc)).total_seconds() if c.get("trial_ends_at") else 0
    left = math.ceil(secs / 86400) if secs > 0 else 0  # a partial last day still counts: never charge before the trial ends
    recurring = {"frequency": 1, "frequency_type": "months", "transaction_amount": (c["price_cents"] / 100) if c.get("price_cents") else PRICE, "currency_id": "BRL"}
    if left >= 1:
        recurring["free_trial"] = {"frequency": left, "frequency_type": "days"}
    front = os.environ["FRONTEND_URL"].rstrip("/")
    sub = await mp_request("POST", "/preapproval", json={
        "reason": f"{c.get('reseller_brand') or 'Pulse Zoom'} - plano mensal", "external_reference": c["_id"], "payer_email": c["email"],
        "auto_recurring": recurring, "back_url": f"{front}/assinatura?empresa={c['_id']}", "status": "pending"})
    await db.companies.update_one({"_id": c["_id"]}, {"$set": {"mp_preapproval_id": sub["id"], "mp_status": sub.get("status"),
                                                               "init_point": sub["init_point"], "checkout_at": now_iso()}})
    return sub["init_point"]


async def use_account(c: dict) -> None:
    """Companies sold by a reseller are charged on the reseller's own Mercado Pago account."""
    if not c.get("reseller_id"):
        MP_ACCOUNT.set(None)
        return
    r = await db.companies.find_one({"_id": c["reseller_id"]}, {"reseller": 1}) or {}
    mp = (r.get("reseller") or {}).get("mp") or {}
    if not mp.get("token"):
        raise HTTPException(503, "Pagamento ainda não configurado pela revenda. Fale com quem te indicou o sistema.")
    MP_ACCOUNT.set({"token": mp["token"], "secret": mp.get("webhook_secret"), "rid": c["reseller_id"]})


def _same_account(c: dict) -> bool:
    """A Mercado Pago event only touches companies charged on that same account."""
    acc = MP_ACCOUNT.get()
    return (c.get("reseller_id") or None) == (acc["rid"] if acc else None)


async def mp_request(method: str, path: str, idem: str | None = None, **kw) -> dict:
    acc = MP_ACCOUNT.get()
    token = acc["token"] if acc else os.environ.get("MP_ACCESS_TOKEN") or PLATFORM_MP.get("token")
    if not token:
        raise HTTPException(503, "Pagamento ainda não configurado. Tente novamente mais tarde.")
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json", **({"X-Idempotency-Key": idem} if idem else {})}
    async with httpx.AsyncClient(base_url=MP, timeout=15.0) as c:
        r = await c.request(method, path, headers=headers, **kw)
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
    acc = MP_ACCOUNT.get()
    secret = acc.get("secret") if acc else os.environ.get("MP_WEBHOOK_SECRET") or PLATFORM_MP.get("webhook_secret")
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
    if patch.get("status") == "cancelled" and c.get("status") != "cancelled":
        patch = {**patch, "cancelled_at": now_iso()}
    if "status" in patch:
        # the trial-expiry job may have just marked it "expired": a confirmed card or payment still unlocks it
        was = [c.get("status"), "expired"] if patch["status"] in ("trial", "active") else [c.get("status")]
        res = await db.companies.update_one({"_id": c["_id"], "status": {"$in": was}, "admin_suspended": {"$ne": True}}, {"$set": patch})
        if res.matched_count:
            return
        patch = {k: v for k, v in patch.items() if k != "status"}
    await db.companies.update_one({"_id": c["_id"]}, {"$set": patch})


async def sync_subscription(preapproval_id: str) -> None:
    sub = await mp_request("GET", f"/preapproval/{preapproval_id}")
    cid = sub.get("external_reference")
    c = await db.companies.find_one({"_id": cid}) if cid else None
    if not c or not _same_account(c):
        return
    mp_status = sub.get("status")
    status = STATUS_MAP.get(mp_status, c.get("status"))
    if mp_status == "pending" and c.get("status") in ("trial", "expired"):
        status = c.get("status")  # card not registered yet: the trial (or its end) stays as it is
    if status == "active" and c.get("trial_ends_at", "") > now_iso() and not c.get("last_payment_at"):
        status = "trial"
    if c.get("admin_suspended") or c.get("status") == "cancelled":  # the owner's decision wins over the provider's status
        status = c.get("status")
    await _apply(c, {"mp_status": mp_status, "status": status, "mp_preapproval_id": preapproval_id, "updated_at": now_iso()})
    if mp_status == "authorized" and c.get("mp_status") != "authorized":
        await _alert(c, "new")
    elif status in ("suspended", "cancelled") and c.get("status") not in ("suspended", "cancelled"):
        await _alert({**c, "status": status}, "suspended")


async def sync_payment(payment_id: str, authorized: bool = False) -> None:
    p = await mp_request("GET", f"/authorized_payments/{payment_id}" if authorized else f"/v1/payments/{payment_id}")
    if (p.get("external_reference") or "").startswith("rfee:"):
        if not MP_ACCOUNT.get():  # reseller invoices are paid only on the platform's account
            await invoice_paid(p)
        return
    pre = p.get("preapproval_id")
    c = await db.companies.find_one({"mp_preapproval_id": pre}) if pre else None
    if not c and p.get("external_reference"):
        c = await db.companies.find_one({"_id": p["external_reference"]})
    if not c or not _same_account(c):
        return
    st = p.get("status")
    patch = {"last_payment_status": st, "updated_at": now_iso()}
    if c.get("status") == "cancelled" or c.get("admin_suspended"):
        await db.companies.update_one({"_id": c["_id"]}, {"$set": patch})
        return
    if st in ("approved", "processed") and p.get("payment_method_id") == "pix" and not pre:
        # PIX month: counted once per payment id, stacked on top of what is still paid
        start = max(c.get("pix_paid_until") or "", now_iso())
        until = (datetime.fromisoformat(start) + timedelta(days=PIX_DAYS)).isoformat()
        if (await db.companies.update_one({"_id": c["_id"], "pix_paid_ids": {"$ne": str(p["id"])}},
                                          {"$set": {"pix_paid_until": until}, "$push": {"pix_paid_ids": str(p["id"])}})).modified_count == 0:
            return
    if st in ("approved", "processed"):
        patch.update(last_payment_at=now_iso(), status="active")
        if c.get("reseller_id"):
            await _alert(c, "paid")
        if c.get("referred_by"):  # one credit per referred company, in a single idempotent write
            await db.companies.update_one({"_id": c["referred_by"], "referral_from": {"$ne": c["_id"]}},
                                          {"$inc": {"referral_credits": 1}, "$addToSet": {"referral_from": c["_id"]},
                                           "$push": {"referrals": {"company": c.get("company"), "at": now_iso()}}})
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


RESELLER_DEFAULTS = {"price_cents": int(PRICE * 100), "trial_days": TRIAL_DAYS, "brand": "", "support_phone": "", "alert_phone": ""}


async def _active_reseller(rid: str) -> dict | None:
    r = await db.companies.find_one({"_id": rid, "reseller.enabled": True, "status": {"$in": ["trial", "active", "owner"]}}, {"company": 1, "reseller": 1})
    if not r or not ((r["reseller"].get("mp") or {}).get("token")):
        return None
    cfg = {**RESELLER_DEFAULTS, **{k: v for k, v in r["reseller"].items() if k in RESELLER_DEFAULTS and v not in (None, "")}}
    return {"id": r["_id"], **cfg, "brand": cfg["brand"] or r.get("company") or "Pulse Zoom"}


def public_router() -> APIRouter:
    r = APIRouter(prefix="/api")

    @r.post("/signup/company")
    async def signup(body: SignupIn):
        email = body.email.lower()
        old = await db.companies.find_one({"email": email, "status": {"$in": ["trial", "active", "pending_payment", "expired", "suspended"]}},
                                         {"_id": 1, "status": 1})
        # a returning cancelled subscriber gets a new space, but no second free trial
        returning = bool(await db.companies.find_one({"email": email, "status": "cancelled"}, {"_id": 1}))
        if old:
            msg = ("O teste grátis deste e-mail já foi usado. Assine pela página da sua assinatura para continuar." if old["status"] in ("expired", "suspended")
                   else "Já existe uma empresa com este e-mail. Fale com o suporte se precisar de ajuda.")
            raise HTTPException(409, msg)
        cid = new_id()
        referrer = await db.companies.find_one({"_id": body.ref, "status": {"$in": ["trial", "active"]}}, {"company": 1}) if body.ref else None
        rv = await _active_reseller(body.rev) if body.rev else None
        days = rv["trial_days"] if rv else TRIAL_DAYS
        trial_end = (datetime.now(timezone.utc) + timedelta(days=0 if returning else days)).isoformat()
        sold = {"reseller_id": rv["id"], "reseller_name": rv["brand"], "reseller_brand": rv["brand"], "price_cents": rv["price_cents"]} if rv else {}
        doc = {"_id": cid, **body.model_dump(exclude={"ref", "rev"}), **sold, "email": email, "phone": re.sub(r"\D", "", body.phone),
               "status": "expired" if returning else "trial",
               "trial_ends_at": trial_end, "created_at": now_iso(), "trial_notice_at": None, "welcome_email_at": None,
               "referred_by": referrer["_id"] if referrer else None, "referred_by_name": referrer.get("company") if referrer else None}
        await db.companies.insert_one(doc)  # free trial starts now; the card is asked for later
        if not returning:
            await _alert(doc, "trial")
            await send_welcome(doc)
        return {"id": cid}

    @r.post("/signup/company/{cid}/checkout")
    async def signup_checkout(cid: str):
        """Public (the random id is the key): opens Mercado Pago to register the card."""
        c = await db.companies.find_one({"_id": cid})
        if not c or c["_id"] == "company_1" or c["status"] in ("cancelled", "checkout_error"):
            raise HTTPException(404, "Cadastro não encontrado")
        if c.get("mp_status") == "authorized":
            raise HTTPException(409, "A assinatura já está ativa. Para trocar o cartão use o botão Atualizar cartão.")
        # one checkout at a time per company: double clicks and parallel tabs wait for the same Mercado Pago link
        now = datetime.now(timezone.utc)
        claimed = (await db.companies.update_one(
            {"_id": cid, "$or": [{"checkout_lock_until": None}, {"checkout_lock_until": {"$lt": now.isoformat()}}]},
            {"$set": {"checkout_lock_until": (now + timedelta(seconds=45)).isoformat()}})).modified_count
        if not claimed:
            for _ in range(20):
                await asyncio.sleep(1)
                c = await db.companies.find_one({"_id": cid}, {"init_point": 1, "checkout_lock_until": 1})
                if not c.get("checkout_lock_until") and c.get("init_point"):
                    return {"init_point": c["init_point"]}
            raise HTTPException(409, "Já estamos abrindo o pagamento. Aguarde alguns segundos e tente de novo.")
        try:
            await use_account(c)
            return {"init_point": await _reuse_or_create(c)}
        finally:
            await db.companies.update_one({"_id": cid}, {"$set": {"checkout_lock_until": None}})

    @r.post("/signup/company/{cid}/pix")
    async def signup_pix(cid: str):
        """Public (the random id is the key): a PIX QR code for one month; approved = liberado sozinho."""
        c = await db.companies.find_one({"_id": cid})
        if not c or c["_id"] == "company_1" or c["status"] in ("cancelled", "checkout_error"):
            raise HTTPException(404, "Cadastro não encontrado")
        if c.get("admin_suspended"):
            raise HTTPException(409, "Acesso suspenso pelo suporte. Fale com quem te vendeu o sistema.")
        await use_account(c)
        return await pix_charge(c)

    @r.get("/signup/company/{cid}/pix/{pid}")
    async def signup_pix_status(cid: str, pid: str):
        """Polled by the PIX window; also applies the payment if the webhook has not arrived yet."""
        c = await db.companies.find_one({"_id": cid}, {"pix_last": 1, "pix_paid_ids": 1, "reseller_id": 1})
        if not c or (c.get("pix_last") or {}).get("id") != pid:
            raise HTTPException(404, "Pagamento não encontrado")
        if pid in (c.get("pix_paid_ids") or []):
            return {"status": "approved"}
        await use_account(c)
        p = await mp_request("GET", f"/v1/payments/{pid}")
        if p.get("status") == "approved":
            await sync_payment(pid)
        return {"status": p.get("status")}

    @r.get("/signup/reseller/{rid}")
    async def reseller_public(rid: str):
        """What a reseller's signup link shows: its brand, price, trial and support WhatsApp."""
        rv = await _active_reseller(rid)
        if not rv:
            raise HTTPException(404, "Link de revenda inválido")
        return {k: rv[k] for k in ("brand", "price_cents", "trial_days", "support_phone")}

    @r.get("/signup/company/{cid}")
    async def signup_status(cid: str):
        c = await db.companies.find_one({"_id": cid})
        if not c or c["_id"] == "company_1":
            raise HTTPException(404, "Cadastro não encontrado")
        # the link itself is the access key (random id), so only non-sensitive subscription data is shown
        return {"company": c["company"], "status": "expired" if trial_over(c) else c["status"], "trial_ends_at": c.get("trial_ends_at"),
                "last_payment_at": c.get("last_payment_at"), "last_payment_status": c.get("last_payment_status"),
                "has_card": c.get("mp_status") == "authorized", "checkout_url": None,
                "email_hint": re.sub(r"(^.).*(@.*$)", r"\1***\2", c.get("email") or "")}

    @r.post("/webhooks/mercadopago")
    async def mp_webhook(request: Request, background: BackgroundTasks, x_signature: str | None = Header(None),
                         x_request_id: str | None = Header(None)):
        try:
            body = await request.json()
        except Exception:
            body = {}
        data_id = request.query_params.get("data.id") or str((body.get("data") or {}).get("id") or "")
        rev = request.query_params.get("rev")
        if rev:  # a reseller's own Mercado Pago account (its notification URL carries ?rev=<id>)
            try:
                await use_account({"reseller_id": rev})
            except HTTPException:
                raise HTTPException(401, "invalid signature")
        else:
            MP_ACCOUNT.set(None)
        if not valid_signature(x_signature or "", x_request_id or "", data_id):
            raise HTTPException(401, "invalid signature")
        topic = body.get("type") or request.query_params.get("type") or ""
        event_id = f"{rev + ':' if rev else ''}{topic}:{data_id}:{x_request_id}"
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
    action: str = Field(pattern="^(suspend|reactivate|cancel|referral_given)$")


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

    @r.get("/platform-mp")
    async def platform_mp():
        return {"from_env": bool(os.environ.get("MP_ACCESS_TOKEN")), "account": PLATFORM_MP.get("account", ""), "saved_at": PLATFORM_MP.get("saved_at")}

    @r.put("/platform-mp")
    async def save_platform_mp(body: ResellerMp):
        """Mercado Pago that charges this server's subscribers; checked before saving and never sent back."""
        async with httpx.AsyncClient(base_url=MP, timeout=15.0) as h:
            res = await h.get("/users/me", headers={"Authorization": f"Bearer {body.token.strip()}"})
        if res.status_code != 200:
            raise HTTPException(400, "O Mercado Pago não aceitou este Access Token. Copie o de Produção em Suas integrações → Credenciais.")
        doc = {"token": body.token.strip(), "webhook_secret": body.webhook_secret.strip() or PLATFORM_MP.get("webhook_secret", ""),
               "account": res.json().get("nickname") or res.json().get("email") or "", "saved_at": now_iso()}
        await raw_db.settings.update_one({"_id": "platform_mp"}, {"$set": doc}, upsert=True)
        await load_platform_mp()
        return {"ok": True, "account": doc["account"]}

    @r.post("/{cid}/action")
    async def company_action(cid: str, body: CompanyAction):
        c = await db.companies.find_one({"_id": cid})
        if not c:
            raise HTTPException(404, "Empresa não encontrada")
        if body.action == "referral_given":  # the owner gave one free month by hand
            res = await db.companies.update_one({"_id": cid, "referral_credits": {"$gt": 0}}, {"$inc": {"referral_credits": -1, "referral_given": 1}})
            if not res.modified_count:
                raise HTTPException(409, "Esta empresa não tem mês grátis a receber")
            return _company_out(await db.companies.find_one({"_id": cid}))
        if body.action == "cancel" and c.get("mp_preapproval_id"):
            await use_account(c)
            await _cancel_at_mp(c["mp_preapproval_id"])
        status = {"suspend": "suspended", "reactivate": "active", "cancel": "cancelled"}[body.action]
        await db.companies.update_one({"_id": cid}, {"$set": {"status": status, "admin_suspended": body.action == "suspend", "updated_at": now_iso(),
                                                              **({"cancelled_at": now_iso()} if status == "cancelled" else {})}})
        return _company_out(await db.companies.find_one({"_id": cid}))

    @r.get("/{cid}/reseller-report")
    async def owner_reseller_report(cid: str):
        return await reseller_report(cid)

    @r.get("/reseller-invoices")
    async def all_invoices():
        return [{**{k: i.get(k) for k in ("rid", "reseller", "month", "active", "amount_cents", "status", "paid_at", "error", "paid_manually")}, "id": i["_id"]}
                async for i in db.reseller_invoices.find({"status": {"$ne": "free"}}).sort("month", -1).limit(200)]

    @r.post("/reseller-invoices/{iid}/pay")
    async def pay_invoice_manually(iid: str):
        """Baixa manual (Pix/dinheiro por fora): marca paga e, se estava suspensa, reativa a revenda e as empresas dela."""
        inv = await db.reseller_invoices.find_one_and_update({"_id": iid, "status": "open"}, {"$set": {"status": "paid", "paid_at": now_iso(), "paid_manually": True}})
        if not inv:
            raise HTTPException(404, "Mensalidade não encontrada ou já paga")
        if inv.get("suspended_at"):
            await _lift_debt(inv)
        await _to_reseller(inv["rid"], f"✅ Recebemos o pagamento da revenda de {_month_label(inv['month'])}: R$ {inv['amount_cents'] / 100:.2f}. Obrigado!".replace(".", ",", 1))
        return {"ok": True}

    @r.post("/reseller-invoices/{iid}/unpay")
    async def undo_manual_payment(iid: str):
        """Desfaz uma baixa manual: a mensalidade volta a ficar em aberto e segue a regra normal de aviso/suspensão."""
        inv = await db.reseller_invoices.find_one_and_update({"_id": iid, "status": "paid", "paid_manually": True},
                                                             {"$set": {"status": "open"}, "$unset": {"paid_at": "", "paid_manually": "", "suspended_at": ""}})
        if not inv:
            raise HTTPException(404, "Só dá para desfazer uma baixa manual")
        return {"ok": True}

    @r.post("/{cid}/reseller-pay-month")
    async def pay_reseller_month(cid: str):
        """Baixa manual do mês atual da revenda; cria a mensalidade se ainda não foi gerada."""
        r = await db.companies.find_one({"_id": cid, "reseller.enabled": True}, {"company": 1, "reseller": 1})
        if not r:
            raise HTTPException(404, "Revenda não encontrada")
        month = datetime.now(timezone.utc).strftime("%Y-%m")
        iid = f"{cid}:{month}"
        open_inv = await db.reseller_invoices.find_one({"rid": cid, "status": "open"}, sort=[("month", 1)])
        if open_inv:
            return await pay_invoice_manually(open_inv["_id"])
        if await db.reseller_invoices.find_one({"_id": iid, "status": "paid"}, {"_id": 1}):
            raise HTTPException(400, "A mensalidade deste mês já está paga")
        active = await db.companies.count_documents({"reseller_id": cid, "status": "active"})
        fee = r["reseller"].get("fee_cents", 0)
        await db.reseller_invoices.update_one({"_id": iid}, {"$set": {
            "rid": cid, "reseller": r.get("company"), "month": month, "active": active, "fee_cents": fee, "amount_cents": active * fee,
            "status": "paid", "paid_at": now_iso(), "paid_manually": True, "created_at": now_iso()}}, upsert=True)
        await _to_reseller(cid, f"✅ Recebemos o pagamento da revenda de {_month_label(month)}: R$ {active * fee / 100:.2f}. Obrigado!".replace(".", ",", 1))
        return {"ok": True}

    @r.post("/{cid}/pay-month")
    async def pay_company_month(cid: str):
        """Baixa manual da mensalidade da empresa (Pix/dinheiro por fora): encerra o teste e paga 30 dias a partir de hoje
        (ou a partir do fim do mês já pago)."""
        c = await db.companies.find_one({"_id": cid})
        if not c:
            raise HTTPException(404, "Empresa não encontrada")
        if c.get("status") == "cancelled":
            raise HTTPException(400, "Assinatura cancelada: reative antes de dar baixa")
        start = max(c.get("pix_paid_until") or "", now_iso()) if c.get("status") == "active" else now_iso()
        until = (datetime.fromisoformat(start) + timedelta(days=PIX_DAYS)).isoformat()
        prev = {k: c.get(k) for k in ("status", "pix_paid_until", "trial_ends_at", "last_payment_at", "last_payment_status", "admin_suspended")}
        await db.companies.update_one({"_id": cid}, {"$set": {
            "status": "active", "pix_paid_until": until, "trial_ends_at": min(c.get("trial_ends_at") or now_iso(), now_iso()),
            "last_payment_at": now_iso(), "last_payment_status": "baixa manual", "admin_suspended": False, "manual_pay_prev": prev, "updated_at": now_iso()},
            "$push": {"manual_payments": {"at": now_iso(), "until": until}}})
        if c.get("referred_by"):
            await db.companies.update_one({"_id": c["referred_by"], "referral_from": {"$ne": cid}},
                                          {"$inc": {"referral_credits": 1}, "$addToSet": {"referral_from": cid},
                                           "$push": {"referrals": {"company": c.get("company"), "at": now_iso()}}})
        return _company_out(await db.companies.find_one({"_id": cid}))

    @r.post("/{cid}/unpay-month")
    async def undo_company_month(cid: str):
        """Desfaz a última baixa manual da empresa: volta status, teste e vencimento como estavam."""
        c = await db.companies.find_one({"_id": cid, "manual_pay_prev": {"$type": "object"}})
        if not c:
            raise HTTPException(404, "Não há baixa manual para desfazer")
        prev = c["manual_pay_prev"]
        await db.companies.update_one({"_id": cid}, {"$set": {**{k: v for k, v in prev.items() if v is not None}, "updated_at": now_iso()},
                                                     "$unset": {"manual_pay_prev": "", **{k: "" for k, v in prev.items() if v is None}},
                                                     "$pop": {"manual_payments": 1}})
        return _company_out(await db.companies.find_one({"_id": cid}))

    class ResellerSet(BaseModel):
        enabled: bool
        fee_cents: int = Field(0, ge=0, le=10_000_00)

    @r.post("/{cid}/reseller")
    async def set_reseller(cid: str, body: ResellerSet):
        """The owner turns a subscriber into a reseller (own signup link, prices and Mercado Pago) and sets what it owes per active company."""
        if cid == "company_1" or not await db.companies.find_one({"_id": cid}, {"_id": 1}):
            raise HTTPException(404, "Empresa não encontrada")
        await db.companies.update_one({"_id": cid}, {"$set": {"reseller.enabled": body.enabled, "reseller.fee_cents": body.fee_cents, "updated_at": now_iso()}})
        return _company_out(await db.companies.find_one({"_id": cid}))

    @r.post("/{cid}/sync")
    async def company_sync(cid: str):
        c = await db.companies.find_one({"_id": cid})
        if not c or not c.get("mp_preapproval_id"):
            raise HTTPException(404, "Empresa sem assinatura")
        await use_account(c)
        await sync_subscription(c["mp_preapproval_id"])
        return _company_out(await db.companies.find_one({"_id": cid}))

    class DeleteIn(BaseModel):
        confirm: str = Field(min_length=1, max_length=200)

    @r.post("/{cid}/delete")
    async def delete_company(cid: str, body: DeleteIn):
        """Owner's explicit request: cancels the subscription, disconnects its WhatsApp and erases every record of THIS company."""
        from core import GLOBAL, raw_db
        from storage import erase_object
        import wa_bridge
        c = await db.companies.find_one({"_id": cid})
        if not c or cid in ("company_1", "") or not isinstance(cid, str):
            raise HTTPException(404, "Empresa não encontrada")
        if body.confirm.strip().lower() != (c.get("company") or "").strip().lower():
            raise HTTPException(400, "Digite o nome da empresa exatamente como aparece para confirmar")
        if c.get("mp_preapproval_id"):
            await use_account(c)
            await _cancel_at_mp(c["mp_preapproval_id"])
        b = wa_bridge.bridges.pop(cid, None)
        if b:
            try:
                await b._in_company(b.stop, True)  # logout: the phone leaves the linked devices
            except Exception:
                log.exception("stop bridge %s", cid)
        for path in (wa_bridge.session_path(cid), wa_bridge.session_path(cid) + ".snapshot"):
            try:
                os.remove(path)
            except FileNotFoundError:
                pass
        # its photos, videos, documents, backups and WhatsApp session copy (never a path another company still uses)
        paths = {f["storage_path"] async for f in raw_db.files.find({"company_id": cid}, {"storage_path": 1}) if f.get("storage_path")}
        paths |= {b["path"] async for b in raw_db.backups.find({"company_id": cid}, {"path": 1}) if b.get("path")}
        paths |= {w["backup_path"] async for w in raw_db.wa_connection.find({"company_id": cid}, {"backup_path": 1}) if w.get("backup_path")}
        shared = {f["storage_path"] async for f in raw_db.files.find({"storage_path": {"$in": list(paths)}, "company_id": {"$ne": cid}}, {"storage_path": 1})}
        erased = 0
        for path in paths - shared:
            try:
                await asyncio.to_thread(erase_object, path)
                erased += 1
            except Exception:
                log.exception("erase %s", path)
        removed = {"arquivos": erased} if erased else {}
        for name in await raw_db.list_collection_names():
            if name in GLOBAL:
                continue
            n = (await raw_db[name].delete_many({"company_id": cid})).deleted_count  # strictly this company's documents
            if n:
                removed[name] = n
        await raw_db.companies.delete_one({"_id": cid})
        log.warning("company %s (%s) deleted by the owner: %s", cid, c.get("company"), removed)
        return {"ok": True, "removed": removed}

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
        + (f'<p style="margin:0 0 12px;font-size:15px;line-height:22px">Depois disso, a assinatura de R$ {price}'
           ' por mês é cobrada automaticamente no cartão que você cadastrou no Mercado Pago. Não precisa fazer nada para continuar usando.</p>'
           if c.get("mp_status") == "authorized" else
           f'<p style="margin:0 0 12px;font-size:15px;line-height:22px">Para continuar usando depois disso, cadastre o cartão no Mercado Pago: '
           f'R$ {price} por mês, e os dias de teste que faltam continuam grátis. Sem o cartão, o acesso é pausado no fim do teste '
           '(seus dados ficam guardados).</p>')
        + '<p style="margin:0 0 20px;font-size:15px;line-height:22px">Use o botão abaixo para ver a sua assinatura.</p>'
        f'<a href="{link}" style="display:inline-block;background:#10b981;color:#06281d;text-decoration:none;font-weight:bold;'
        'padding:12px 22px;border-radius:8px;font-size:15px">'
        + ("Ver minha assinatura" if c.get("mp_status") == "authorized" else "Assinar agora") + '</a>'
        '<p style="margin:24px 0 0;font-size:12px;color:#7b8794">Enviado por Pulse Zoom. Nunca pedimos sua senha ou os dados do cartão por e-mail. '
        'Dúvidas? É só responder este e-mail.</p>'
        '</td></tr></table></td></tr></table>')


async def send_trial_notices() -> int:
    """Once per company: e-mail the owner 3 days before the free trial ends (run by the 15-min cron)."""
    from emailer import send_email
    now = datetime.now(timezone.utc)
    front = os.environ["FRONTEND_URL"].rstrip("/")
    sent = 0
    await db.companies.update_many({"status": "trial", "trial_ends_at": {"$lt": now.isoformat()}, "mp_status": {"$ne": "authorized"}},
                                   {"$set": {"status": "expired", "expired_at": now_iso()}})  # trial over without a card: blocked until subscribing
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
        f'<p style="margin:0 0 16px;font-size:15px;line-height:22px">O teste grátis de 15 dias da <strong>{escape(c.get("company") or "")}</strong> '
        f'já começou e vai até <strong>{end}</strong>. Não precisa de cartão agora. Veja os primeiros passos:</p>'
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


class ResellerCfg(BaseModel):
    price_cents: int = Field(ge=500, le=1_000_000)
    trial_days: int = Field(ge=0, le=60)
    brand: str = Field("", max_length=80)
    support_phone: str = Field("", max_length=20)
    alert_phone: str = Field("", max_length=20)


class ResellerMp(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    webhook_secret: str = Field("", max_length=200)


class ResellerAction(BaseModel):
    action: str = Field(pattern="^(suspend|reactivate)$")


def reseller_router(admin_user) -> APIRouter:
    async def reseller(user: dict = Depends(admin_user)) -> dict:
        cid = user.get("company_id") or "company_1"
        c = await db.companies.find_one({"_id": cid, "reseller.enabled": True})
        if not c:
            raise HTTPException(403, "Esta empresa não é revenda")
        return c

    r = APIRouter(prefix="/api/reseller")

    @r.get("")
    async def overview(c: dict = Depends(reseller)):
        rv = c["reseller"]
        mp = rv.get("mp") or {}
        clients = await db.companies.find({"reseller_id": c["_id"], "status": {"$nin": ["checkout_error"]}}).sort("created_at", -1).to_list(2000)
        active = sum(1 for x in clients if x.get("status") == "active")
        front = os.environ["FRONTEND_URL"].rstrip("/")
        api_base = os.environ.get("PUBLIC_API_URL", front).rstrip("/")
        invoices = [{k: i.get(k) for k in ("month", "active", "fee_cents", "amount_cents", "status", "init_point", "paid_at", "created_at")}
                    async for i in db.reseller_invoices.find({"rid": c["_id"]}).sort("month", -1).limit(12)]
        return {"invoices": invoices, "link": f"{front}/assinar?rev={c['_id']}", "webhook_url": f"{api_base}/api/webhooks/mercadopago?rev={c['_id']}",
                "settings": {**RESELLER_DEFAULTS, **{k: rv.get(k) for k in RESELLER_DEFAULTS if rv.get(k) not in (None, "")}},
                "mp": {"configured": bool(mp.get("token")), "token_hint": ("…" + mp["token"][-4:]) if mp.get("token") else "",
                       "has_secret": bool(mp.get("webhook_secret"))},
                "fee_cents": rv.get("fee_cents", 0), "active": active, "owed_cents": active * rv.get("fee_cents", 0),
                "clients": [{k: x.get(k) for k in ("company", "owner_name", "email", "phone", "status", "trial_ends_at", "last_payment_at", "created_at", "price_cents")}
                            | {"id": x["_id"], "status": "expired" if trial_over(x) else x.get("status")} for x in clients]}

    @r.get("/report")
    async def my_report(c: dict = Depends(reseller)):
        return await reseller_report(c["_id"])

    @r.put("/settings")
    async def save_settings(body: ResellerCfg, c: dict = Depends(reseller)):
        patch = {f"reseller.{k}": v for k, v in body.model_dump().items()}
        patch["reseller.support_phone"] = re.sub(r"\D", "", body.support_phone)
        patch["reseller.alert_phone"] = re.sub(r"\D", "", body.alert_phone)
        await db.companies.update_one({"_id": c["_id"]}, {"$set": {**patch, "updated_at": now_iso()}})
        return {"ok": True}

    @r.put("/mercadopago")
    async def save_mp(body: ResellerMp, c: dict = Depends(reseller)):
        """The reseller's own Mercado Pago credentials; checked against Mercado Pago before saving. Never sent back."""
        async with httpx.AsyncClient(base_url=MP, timeout=15.0) as h:
            res = await h.get("/users/me", headers={"Authorization": f"Bearer {body.token.strip()}"})
        if res.status_code != 200:
            raise HTTPException(400, "O Mercado Pago não aceitou este Access Token. Copie o de Produção em Suas integrações → Credenciais.")
        mp = {"token": body.token.strip(), "webhook_secret": body.webhook_secret.strip() or ((c["reseller"].get("mp") or {}).get("webhook_secret") or ""),
              "account": (res.json().get("nickname") or res.json().get("email") or ""), "saved_at": now_iso()}
        await db.companies.update_one({"_id": c["_id"]}, {"$set": {"reseller.mp": mp}})
        return {"ok": True, "account": mp["account"]}

    @r.post("/clients/{cid}/action")
    async def client_action(cid: str, body: ResellerAction, c: dict = Depends(reseller)):
        x = await db.companies.find_one({"_id": cid, "reseller_id": c["_id"]})
        if not x:
            raise HTTPException(404, "Empresa não encontrada")
        status = "suspended" if body.action == "suspend" else ("active" if x.get("last_payment_at") or x.get("mp_status") == "authorized" else "trial")
        await db.companies.update_one({"_id": cid}, {"$set": {"status": status, "admin_suspended": body.action == "suspend", "updated_at": now_iso()}})
        return {"ok": True, "status": status}

    return r


# ---------------- Reseller monthly invoice (platform's Mercado Pago) ----------------
MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
RESELLER_HOOK = None  # set by server: WhatsApp to a reseller's alert number


async def _to_reseller(rid: str, text: str) -> None:
    if RESELLER_HOOK:
        try:
            await RESELLER_HOOK(rid, text)
        except Exception:
            log.exception("reseller whatsapp")


def _month_label(m: str) -> str:
    return f"{MONTHS[int(m[5:7]) - 1]}/{m[:4]}"


async def create_reseller_invoices() -> int:
    """Day 1 of each month (runs every 15 min, idempotent): one Mercado Pago payment link per reseller = active companies × fee."""
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    made = 0
    async for r in db.companies.find({"reseller.enabled": True, "reseller.fee_cents": {"$gt": 0}}, {"company": 1, "reseller": 1}):
        iid = f"{r['_id']}:{month}"
        if await db.reseller_invoices.find_one({"_id": iid}, {"_id": 1}):
            continue
        active = await db.companies.count_documents({"reseller_id": r["_id"], "status": "active"})
        fee = r["reseller"]["fee_cents"]
        doc = {"_id": iid, "rid": r["_id"], "reseller": r.get("company"), "month": month, "active": active, "fee_cents": fee,
               "amount_cents": active * fee, "status": "open" if active else "free", "created_at": now_iso()}
        try:
            await db.reseller_invoices.insert_one(doc)
        except Exception:
            continue  # another replica made it
        if not active:
            continue
        MP_ACCOUNT.set(None)
        front = os.environ["FRONTEND_URL"].rstrip("/")
        try:
            pref = await mp_request("POST", "/checkout/preferences", json={
                "items": [{"title": f"Pulse Zoom revenda - {active} empresa(s) ativa(s) - {_month_label(month)}", "quantity": 1,
                           "unit_price": round(active * fee / 100, 2), "currency_id": "BRL"}],
                "external_reference": f"rfee:{iid}", "notification_url": f"{front}/api/webhooks/mercadopago",
                "back_urls": {"success": f"{front}/revenda", "pending": f"{front}/revenda", "failure": f"{front}/revenda"}, "auto_return": "approved"})
        except HTTPException as e:
            await db.reseller_invoices.update_one({"_id": iid}, {"$set": {"error": e.detail}})
            continue
        await db.reseller_invoices.update_one({"_id": iid}, {"$set": {"init_point": pref.get("init_point"), "pref_id": pref.get("id")}})
        made += 1
        await _to_reseller(r["_id"], f"🧾 *Mensalidade da revenda - {_month_label(month)}*\n\n{active} empresa(s) ativa(s) × R$ {fee / 100:.2f}".replace(".", ",")
                           + f"\n*Total: R$ {active * fee / 100:.2f}*".replace(".", ",") + f"\n\nPague pelo Mercado Pago:\n{pref.get('init_point')}\n\nTambém aparece em Minha revenda.")
    return made


async def invoice_paid(p: dict) -> None:
    iid = p["external_reference"][5:]
    if p.get("status") not in ("approved", "processed"):
        await db.reseller_invoices.update_one({"_id": iid, "status": "open"}, {"$set": {"last_payment_status": p.get("status")}})
        return
    inv = await db.reseller_invoices.find_one_and_update({"_id": iid, "status": {"$ne": "paid"}}, {"$set": {"status": "paid", "paid_at": now_iso(), "payment_id": str(p.get("id"))}})
    if inv and inv.get("suspended_at"):
        await _lift_debt(inv)
    if inv:
        await _to_reseller(inv["rid"], f"✅ Recebemos o pagamento da revenda de {_month_label(inv['month'])}: R$ {inv['amount_cents'] / 100:.2f}. Obrigado!".replace(".", ",", 1))


async def remind_reseller_invoices() -> None:
    """Open invoice for more than 7 days: one reminder to the reseller (and the owner sees it in Empresas assinantes)."""
    limit = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    async for inv in db.reseller_invoices.find({"status": "open", "created_at": {"$lt": limit}, "reminded_at": None, "init_point": {"$ne": None}}):
        if (await db.reseller_invoices.update_one({"_id": inv["_id"], "reminded_at": None}, {"$set": {"reminded_at": now_iso()}})).modified_count:
            await _to_reseller(inv["rid"], f"⚠️ *Mensalidade da revenda em atraso* ({_month_label(inv['month'])})\nTotal: R$ {inv['amount_cents'] / 100:.2f}".replace(".", ",")
                               + f"\n\nPague pelo Mercado Pago:\n{inv['init_point']}")


async def alert_trial_over() -> None:
    """Reseller companies whose free trial ended without a card: the reseller is told once."""
    async for c in db.companies.find({"reseller_id": {"$ne": None}, "status": "trial", "trial_ends_at": {"$lt": now_iso()}, "mp_status": {"$ne": "authorized"},
                                      "alerts.trial_over": None}):
        await _alert(c, "trial_over")


DEBT_DAYS = 15


WARN_DAYS_BEFORE = 3


async def warn_before_suspension() -> None:
    """Once per invoice, 3 days before the suspension: WhatsApp the reseller with the date and the payment link."""
    now = datetime.now(timezone.utc)
    limit = (now - timedelta(days=DEBT_DAYS - WARN_DAYS_BEFORE)).isoformat()
    async for inv in db.reseller_invoices.find({"status": "open", "created_at": {"$lt": limit}, "suspended_at": None, "warned_at": None}):
        if not (await db.reseller_invoices.update_one({"_id": inv["_id"], "warned_at": None}, {"$set": {"warned_at": now_iso()}})).modified_count:
            continue
        due = datetime.fromisoformat(inv["created_at"]) + timedelta(days=DEBT_DAYS)
        n = await db.companies.count_documents({"reseller_id": inv["rid"], "status": {"$nin": ["cancelled", "suspended"]}})
        await _to_reseller(inv["rid"], f"🚨 *Sua revenda será suspensa em {max(1, -int(-(due - now).total_seconds() // 86400))} dia(s)*\n\nMensalidade de {_month_label(inv['month'])} em aberto: "
                           + f"*R$ {inv['amount_cents'] / 100:.2f}*".replace(".", ",")
                           + f"\nSem o pagamento até {due.astimezone(timezone(timedelta(hours=-3))).strftime('%d/%m')}, sua conta" + (f" e as {n} empresa(s) dos seus clientes serão suspensas." if n else " será suspensa.")
                           + f"\n\nPague agora pelo Mercado Pago:\n{inv.get('init_point') or 'veja em Minha revenda'}")


async def suspend_late_resellers() -> None:
    """Invoice open for 15 days: the reseller and every company it sold are suspended; paying the invoice brings them back."""
    limit = (datetime.now(timezone.utc) - timedelta(days=DEBT_DAYS)).isoformat()
    async for inv in db.reseller_invoices.find({"status": "open", "created_at": {"$lt": limit}, "suspended_at": None}):
        if not (await db.reseller_invoices.update_one({"_id": inv["_id"], "suspended_at": None}, {"$set": {"suspended_at": now_iso()}})).modified_count:
            continue
        ids = [inv["rid"]] + [c["_id"] async for c in db.companies.find({"reseller_id": inv["rid"]}, {"_id": 1})]
        n = 0
        async for c in db.companies.find({"_id": {"$in": ids}, "status": {"$nin": ["cancelled", "suspended", "checkout_error"]}, "admin_suspended": {"$ne": True}}):
            await db.companies.update_one({"_id": c["_id"]}, {"$set": {"status": "suspended", "admin_suspended": True, "updated_at": now_iso(),
                                                                       "debt_suspended": {"invoice": inv["_id"], "prev_status": c.get("status")}}})
            n += 1
        await _to_reseller(inv["rid"], f"⛔ *Revenda suspensa por falta de pagamento* ({_month_label(inv['month'])})\nSua conta e as empresas dos seus clientes foram suspensas."
                           + f"\n\nAssim que pagar, tudo volta a funcionar sozinho:\n{inv.get('init_point') or ''}")
        if OWNER_HOOK:
            await OWNER_HOOK(f"⛔ *Revenda suspensa por atraso*\n\n*{inv.get('reseller')}* · {_month_label(inv['month'])} · R$ {inv['amount_cents'] / 100:.2f}".replace(".", ",")
                             + f"\n{n} conta(s) suspensa(s). Voltam sozinhas quando a revenda pagar.")


async def _lift_debt(inv: dict) -> None:
    async for c in db.companies.find({"debt_suspended.invoice": inv["_id"]}):
        await db.companies.update_one({"_id": c["_id"], "debt_suspended.invoice": inv["_id"]},
                                      {"$set": {"status": c["debt_suspended"].get("prev_status") or "active", "admin_suspended": False, "updated_at": now_iso()},
                                       "$unset": {"debt_suspended": ""}})
    await _to_reseller(inv["rid"], "✅ Pagamento recebido: sua revenda e as empresas dos seus clientes voltaram a funcionar.")


PLATFORM_MP: dict = {}  # full-edition installs: the owner's Mercado Pago saved in the panel (hosted uses the environment)


async def load_platform_mp() -> None:
    PLATFORM_MP.clear()
    PLATFORM_MP.update({k: v for k, v in (await raw_db.settings.find_one({"_id": "platform_mp"}) or {}).items() if k != "_id"})


OWNER_HOOK = None  # set by server: WhatsApp to the platform owner's alert number


async def reseller_report(rid: str) -> list[dict]:
    """Last 12 months: new signups, active companies (snapshot on day 1 of each month; live for this month) and cancellations."""
    now = datetime.now(timezone.utc)
    months = []
    y, m = now.year, now.month
    for _ in range(12):
        months.append(f"{y}-{m:02d}")
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    months.reverse()
    rows = {k: {"month": k, "signups": 0, "active": None, "cancelled": 0} for k in months}
    async for c in db.companies.find({"reseller_id": rid}, {"created_at": 1, "status": 1, "cancelled_at": 1, "updated_at": 1}):
        if (c.get("created_at") or "")[:7] in rows:
            rows[c["created_at"][:7]]["signups"] += 1
        if c.get("status") == "cancelled":
            k = (c.get("cancelled_at") or c.get("updated_at") or "")[:7]
            if k in rows:
                rows[k]["cancelled"] += 1
    async for i in db.reseller_invoices.find({"rid": rid, "month": {"$in": months}}, {"month": 1, "active": 1}):
        rows[i["month"]]["active"] = i["active"]
    rows[months[-1]]["active"] = await db.companies.count_documents({"reseller_id": rid, "status": "active"})
    return [{**r, "active": r["active"] or 0, "label": _month_label(r["month"])} for r in rows.values()]
