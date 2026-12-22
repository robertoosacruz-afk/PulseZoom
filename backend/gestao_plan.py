"""Client plan billing: a client with a plan + due date has one open monthly charge in Financeiro; paying it creates the next."""
from datetime import date, timedelta

from pymongo.errors import DuplicateKeyError

from core import db, new_id, now_iso
from gestao import add_days, add_months, today
from gestao_import import norm

LIST_KEYS = ("servers", "plans", "devices", "apps", "sources")
LIST_DEFAULTS = {
    "servers": ["Uniplay", "Fast Play", "Blade", "BabuTV", "UniTV", "Azonix", "Wplay", "Aura"],
    "plans": ["Mensal", "Mensal + Celular", "Mensal + Ativação Ibo", "Mensal + Parcelamento", "Mensal + Reagendamento", "Trimestral", "Semestral", "Anual"],
    "devices": ["TV Box", "Tv Smart Samsung", "Tv Smart LG", "TV Smart AOC ROKU", "TV Smart TCL/TOSHIBA Android", "TV Smart Philco ROKU",
                "Fire Stick", "Celular Android", "Iphone", "Computador Windows"],
    "apps": ["IBO Player", "Xcloud", "Smarters", "XCIPTV"],
    "sources": ["Indicação", "Instagram", "Facebook", "WhatsApp", "Google"],
}
_indexed = False


def next_due(p: dict, iso: str) -> tuple[str, int | None]:
    """Next due date after a payment: a fixed number of days when the ficha says so, else the plan's months on the fixed day."""
    if p.get("period_days"):
        nxt = add_days(iso, p["period_days"])
        return nxt, int(nxt[8:])
    return add_months(iso, period_months(p.get("plan")), p.get("due_day")), p.get("due_day")


def period_months(plan: str) -> int:
    n = norm(plan or "")
    return 12 if "anual" in n else 6 if "semestr" in n else 3 if "trimestr" in n else 2 if "bimestr" in n else 1


async def _index() -> None:
    global _indexed
    if not _indexed:  # at most one open plan charge per client, even with simultaneous saves
        dups = await db.gestao_receivables.aggregate([{"$match": {"status": "open", "plan_client_id": {"$type": "string"}}},
                                                      {"$group": {"_id": "$plan_client_id", "ids": {"$push": "$_id"}, "n": {"$sum": 1}}},
                                                      {"$match": {"n": {"$gt": 1}}}]).to_list(1000)
        for d in dups:  # keep one, cancel the extra copies so the index can be built
            await db.gestao_receivables.update_many({"_id": {"$in": d["ids"][1:]}}, {"$set": {"status": "cancelled", "cancelled_at": now_iso()}})
        await db.gestao_receivables.create_index("plan_client_id", unique=True, name="one_open_plan_charge",
                                                 partialFilterExpression={"status": "open", "plan_client_id": {"$type": "string"}})
        _indexed = True


async def sync_plan_charge(cid: str, allow_past: bool = True) -> None:
    """Keeps the client's open plan charge in line with the ficha (value, due date, method); cancels it when billing is off."""
    await _index()
    c = await db.gestao_clients.find_one({"_id": cid})
    p = (c or {}).get("plan") or {}
    cur = await db.gestao_receivables.find_one({"plan_client_id": cid, "status": "open"})
    if not (c and c.get("status") != "cancelled" and p.get("billing") and p.get("value_cents") and p.get("due_date")):
        if cur and cur.get("sale_id"):
            await _release(cur)
        elif cur:
            await db.gestao_receivables.update_one({"_id": cur["_id"], "status": "open"}, {"$set": {"status": "cancelled", "cancelled_at": now_iso()}})
        return
    if cur and cur.get("sale_id"):
        if cur["due_date"] == p["due_date"] and cur["amount_cents"] + (cur.get("discount_cents") or 0) == p["value_cents"]:
            return
        await _release(cur)
        cur = None
    # a sale installment of the same client, date and value IS this month's charge: no second charge for the same thing
    inst = await db.gestao_receivables.find_one({"client_id": cid, "status": "open", "sale_id": {"$type": "string"}, "plan_client_id": None,
                                                 "due_date": p["due_date"], "amount_cents": p["value_cents"]})
    if inst:
        if cur:
            await db.gestao_receivables.update_one({"_id": cur["_id"], "status": "open"}, {"$set": {"status": "cancelled", "cancelled_at": now_iso(), "merged_into": inst["_id"]}})
        try:
            await db.gestao_receivables.update_one({"_id": inst["_id"], "status": "open"}, {"$set": {"plan_client_id": cid, "plan_label": p.get("plan") or "Plano"}})
            await _use_pending_discount(c, inst["_id"], inst["amount_cents"])
        except DuplicateKeyError:
            pass
        return
    fields = {"amount_cents": p["value_cents"], "due_date": p["due_date"], "method_label": p.get("payment_method") or "",
              "client_name": c["name"], "plan_label": p.get("plan") or "Plano"}
    if cur:
        fields["amount_cents"] += (cur.get("carried_cents") or 0) - (cur.get("discount_cents") or 0)  # carried month + one-off discount stay until the baixa
        await db.gestao_receivables.update_one({"_id": cur["_id"], "status": "open"}, {"$set": fields})
        if c.get("discount_next") and not cur.get("discount_cents"):  # a saved referral credit is used on the open charge too
            await _use_pending_discount(c, cur["_id"], fields["amount_cents"])
        return
    if not allow_past and p["due_date"] < today():
        return
    if await db.gestao_receivables.find_one({"status": "paid", "due_date": p["due_date"], "$or": [
            {"plan_client_id": cid}, {"client_id": cid, "sale_id": {"$type": "string"}, "amount_cents": p["value_cents"]}]}, {"_id": 1}):
        # already paid but the due date was not moved forward (e.g. a failure right after the payment): advance now
        nxt, day = next_due(p, p["due_date"])
        if (await db.gestao_clients.update_one({"_id": cid, "plan.due_date": p["due_date"]}, {"$set": {"plan.due_date": nxt, "plan.due_day": day}})).modified_count:
            await sync_plan_charge(cid, allow_past)
        return
    n = await db.gestao_receivables.count_documents({"plan_client_id": cid, "status": {"$ne": "cancelled"}}) + 1
    rid = new_id()
    try:
        await db.gestao_receivables.insert_one({"_id": rid, "sale_id": None, "plan_client_id": cid, "client_id": cid, "number": n, "of": 0,
                                                "status": "open", "created_at": now_iso(), **fields})
        await _use_pending_discount(c, rid, fields["amount_cents"])
    except DuplicateKeyError:
        pass


async def set_discount(rid: str, base_cents: int, cents: int, note: str, by: str) -> None:
    """One-off discount on one charge (e.g. referral): amount = full value - discount; 0 restores the full value."""
    await db.gestao_receivables.update_one({"_id": rid, "status": "open"}, {
        "$set": {"amount_cents": base_cents - cents, **({"discount_cents": cents, "discount_note": note, "discount_by_name": by} if cents else {})},
        **({} if cents else {"$unset": {"discount_cents": "", "discount_note": "", "discount_by_name": ""}})})


async def _use_pending_discount(c: dict, rid: str, base_cents: int) -> None:
    """A discount saved for "the next monthly charge" is applied once to the new charge, then cleared.
    When it covers the whole charge, the charge gets its baixa automatically (paid with the referral credit)."""
    d = c.get("discount_next")
    if not (d and d.get("cents")):
        return
    if d["cents"] >= base_cents:
        rest = d["cents"] - base_cents
        await db.gestao_clients.update_one({"_id": c["_id"]}, {"$set": {"discount_next": {**d, "cents": rest}}} if rest else {"$unset": {"discount_next": ""}})
        await pay_with_credit(rid, base_cents, d.get("note") or "Desconto")
        return
    await set_discount(rid, base_cents, d["cents"], d.get("note") or "Desconto", d.get("by_name") or "")
    await db.gestao_clients.update_one({"_id": c["_id"]}, {"$unset": {"discount_next": ""}})


async def pay_with_credit(rid: str, base_cents: int, note: str) -> None:
    """Referral credit worth the whole monthly charge: automatic baixa, R$ 0,00 received (it does not enter the cash)."""
    from gestao import fmt_val, log_history
    res = await db.gestao_receivables.update_one({"_id": rid, "status": "open"}, {"$set": {
        "amount_cents": 0, "discount_cents": base_cents, "discount_note": note, "discount_by_name": "Automático",
        "status": "paid", "paid_date": today(), "paid_method": "indicacao", "paid_method_label": "Indicação",
        "paid_at": now_iso(), "paid_by_name": "Automático"}})
    if not res.modified_count:
        return
    rec = await db.gestao_receivables.find_one({"_id": rid})
    await log_history(rec["client_id"], "Automático", "Baixa automática pela indicação", [{"field": f"Mensalidade {rec.get('number', '')}".strip(),
        "old": f"vence {fmt_val('d', rec['due_date'])}", "new": f"paga {fmt_val('d', today())} · Indicação · desconto {fmt_val('amount_cents', base_cents)} ({note})"}])
    await on_charge_paid(rec)
    import asyncio
    from server import send_referral_thanks
    asyncio.create_task(send_referral_thanks(rec["client_id"], note))


async def _release(rec: dict) -> None:
    """A sale installment stops being the client's monthly charge (it stays in the sale as a normal installment)."""
    await db.gestao_receivables.update_one({"_id": rec["_id"]}, {"$unset": {"plan_client_id": "", "plan_label": ""}})


async def merge_paid_duplicates() -> int:
    """Idempotent: a monthly charge paid on its own while the sale had an installment of the same client, date and value
    becomes that installment paid (one record, no double count); then each client's open charge is re-linked."""
    n, touched = 0, set()
    async for pr in db.gestao_receivables.find({"status": "paid", "sale_id": None, "plan_client_id": {"$type": "string"}}):
        inst = await db.gestao_receivables.find_one({"client_id": pr["plan_client_id"], "status": "open", "sale_id": {"$type": "string"},
                                                     "due_date": pr["due_date"], "amount_cents": pr["amount_cents"]})
        if not inst:
            continue
        paid = {k: v for k, v in pr.items() if k.startswith(("paid_", "receipt_"))}
        await db.gestao_receivables.update_one({"_id": inst["_id"], "status": "open"}, {"$set": {
            **paid, "status": "paid", "plan_client_id": pr["plan_client_id"], "plan_label": pr.get("plan_label") or "Plano", "merged_from": pr["_id"]}})
        await db.gestao_receivables.update_one({"_id": pr["_id"]}, {"$set": {"status": "cancelled", "cancelled_at": now_iso(), "merged_into": inst["_id"]}})
        n += 1
        touched.add(pr["plan_client_id"])
    async for c in db.gestao_clients.find({"plan.billing": True, "plan.due_date": {"$type": "string"}}, {"_id": 1}):
        await sync_plan_charge(c["_id"])
    return n


async def on_charge_paid(rec: dict) -> None:
    """Paying a plan charge moves the client's due date forward by the plan period and opens the next charge."""
    cid = rec.get("plan_client_id")
    if not cid:
        return
    p = ((await db.gestao_clients.find_one({"_id": cid}, {"plan": 1})) or {}).get("plan") or {}
    nxt, day = next_due(p, rec["due_date"])
    await db.gestao_clients.update_one({"_id": cid, "plan.due_date": rec["due_date"]}, {"$set": {"plan.due_date": nxt, "plan.due_day": day},
                                                                                   "$unset": {"plan.combined_stack": ""}})
    await sync_plan_charge(cid)
    await notify_client_chats(cid)
    await credit_referrer(cid)
    import asyncio
    from panels import on_paid
    asyncio.create_task(on_paid(cid))  # panel login can take seconds: don't hold the baixa


async def credit_referrer(cid: str, on_signup: bool = False) -> None:
    """The client who referred `cid` gets the automatic referral discount (once): as soon as the referred client is saved
    (on_signup), or on their first monthly charge paid for older records."""
    cfg = ((await db.settings.find_one({"_id": "gestao"}) or {}).get("referral") or {})
    if not (cfg.get("enabled") and cfg.get("cents")):
        return
    c = await db.gestao_clients.find_one({"_id": cid}, {"name": 1, "info.referred_by": 1, "referral_credited": 1})
    ref = ((c or {}).get("info") or {}).get("referred_by", "").strip()
    if not ref or c.get("referral_credited"):
        return
    if not on_signup and await db.gestao_receivables.count_documents({"plan_client_id": cid, "status": "paid"}) != 1:
        return  # only on the first monthly charge
    import re
    from gestao import fmt_val, log_history
    r = await db.gestao_clients.find_one({"_id": {"$ne": cid}, "status": {"$ne": "cancelled"}, "name": {"$regex": f"^{re.escape(ref)}$", "$options": "i"}})
    if not r:
        return
    if (await db.gestao_clients.update_one({"_id": cid, "referral_credited": None}, {"$set": {"referral_credited": {"referrer_id": r["_id"], "cents": cfg["cents"], "at": now_iso()}}})).modified_count == 0:
        return
    cents = cfg["cents"]
    if cfg.get("cents_multi") and await _screens(r.get("plan") or {}) >= 2:
        cents = cfg["cents_multi"]  # referrer with 2 or more screens gets the other value
    cfg = {**cfg, "cents": cents}
    await db.gestao_clients.update_one({"_id": cid}, {"$set": {"referral_credited.cents": cents}})
    note = f"Indicação de {c['name']}"
    ch = await db.gestao_receivables.find_one({"plan_client_id": r["_id"], "status": "open"})
    base = ch and ch["amount_cents"] + (ch.get("discount_cents") or 0)
    if ch and cfg["cents"] >= ch["amount_cents"]:  # covers what is left of this month: automatic baixa, the rest goes to the next one
        rest = cfg["cents"] - ch["amount_cents"]
        if rest:
            pend = (r.get("discount_next") or {}).get("cents") or 0
            await db.gestao_clients.update_one({"_id": r["_id"]}, {"$set": {"discount_next": {"cents": pend + rest, "note": note, "by_name": "Automático", "at": now_iso()}}})
        await pay_with_credit(ch["_id"], base, " + ".join(x for x in (ch.get("discount_note"), note) if x))
        where = "com baixa automática da mensalidade"
    elif ch and not ch.get("discount_cents"):
        await set_discount(ch["_id"], base, cfg["cents"], note, "Automático")
        where = "nesta mensalidade"
    else:  # already discounted (or no open charge): it goes to the next one, adding up with any pending discount
        pend = (r.get("discount_next") or {}).get("cents") or 0
        await db.gestao_clients.update_one({"_id": r["_id"]}, {"$set": {"discount_next": {"cents": pend + cfg["cents"], "note": note, "by_name": "Automático", "at": now_iso()}}})
        where = "na próxima mensalidade"
    await log_history(r["_id"], "Automático", f"Desconto de indicação {where} ({c['name']} {'foi cadastrado' if on_signup else 'pagou a 1ª mensalidade'})",
                      [{"field": "Desconto", "old": "—", "new": fmt_val("x_cents", cfg["cents"])}])
    await notify_client_chats(r["_id"])
    await _bonus_check(r, cfg)


async def _screens(p: dict) -> int:
    """Screens of a plan; empty "Telas" falls back to the plan price table (value R$ 60 = 2 telas)."""
    if p.get("screens"):
        return p["screens"]
    by = ((await db.settings.find_one({"_id": "gestao"}, {"plan_prices": 1}) or {}).get("plan_prices") or {}).get(p.get("plan") or "", {})
    return next((int(k) for k, v in by.items() if v == p.get("value_cents")), 1)


async def _bonus_check(r: dict, cfg: dict) -> None:
    """Every N credited referrals (default 3): reminder for the store to pay the referrer a bonus Pix (Gestão alert + WhatsApp to the owner)."""
    every = cfg.get("bonus_every", 3)
    if not every:
        return
    n = await db.gestao_clients.count_documents({"referral_credited.referrer_id": r["_id"]})
    if n % every:
        return
    bid = f"{r['_id']}:{n}"
    try:
        await db.gestao_referral_bonus.insert_one({"_id": bid, "client_id": r["_id"], "client_name": r["name"], "referrals": n,
                                                   "cents": cfg.get("bonus_cents", 5000), "status": "pending", "created_at": now_iso()})
    except DuplicateKeyError:
        return
    from gestao import log_history
    await log_history(r["_id"], "Automático", f"Chegou a {n} indicações: entregar Pix de bônus", [])
    owner = ((await db.settings.find_one({"_id": "gestao"}) or {}).get("daily_summary") or {}).get("phone")
    if owner:
        try:
            from server import send_owner_text
            await send_owner_text(owner, f"🎁 *{r['name']}* chegou a {n} indicações. Entregar o Pix de bônus de R$ {cfg.get('bonus_cents', 5000) / 100:.2f}".replace(".", ",")
                                  + ".\nDepois marque como pago em Gestão → Financeiro → Lembretes automáticos.")
        except Exception:
            pass


async def notify_client_chats(cid: str) -> None:
    """Chats of this client refresh their due-date badge."""
    from realtime import notify
    c = await db.gestao_clients.find_one({"_id": cid}, {"phone_key": 1, "phone2_key": 1}) or {}
    from core import phone_key
    keys = [v for k in (c.get("phone_key"), c.get("phone2_key")) if k for v in (k, phone_key(k)) if v]  # chat keys are canonical (55 + DDD, no 9th digit)
    if keys:
        async for conv in db.conversations.find({"phone_key": {"$in": keys}}, {"_id": 1}):
            await notify(conv["_id"], "billing")


async def app_alerts(days: int = 3) -> list[dict]:
    """Active clients whose app expires within `days` (or expired in the last 30 days) — shown to the shop only."""
    t = date.fromisoformat(today())
    docs = await db.gestao_clients.find({"status": {"$ne": "cancelled"}, "info.app_due": {"$gte": (t - timedelta(days=30)).isoformat(),
                                                                                         "$lte": (t + timedelta(days=days)).isoformat()}},
                                        {"name": 1, "phone": 1, "info": 1}).sort("info.app_due", 1).to_list(500)
    return [{"id": d["_id"], "name": d["name"], "phone": d.get("phone", ""), "app": d["info"].get("app", ""), "device": d["info"].get("device", ""),
             "app_due": d["info"]["app_due"], "days": (date.fromisoformat(d["info"]["app_due"]) - t).days} for d in docs]


async def provision_plan_charges() -> None:
    async for c in db.gestao_clients.find({"plan.billing": True, "status": {"$ne": "cancelled"}}, {"_id": 1}):
        await sync_plan_charge(c["_id"], allow_past=False)
