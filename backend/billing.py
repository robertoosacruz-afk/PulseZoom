"""Customer due dates: green when on time, red when late, yellow while a rescheduled date holds."""
import calendar
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from contacts import _upsert_op
from core import CURRENT_USER_NAME, db, now_iso
from realtime import notify

router = APIRouter(prefix="/conversations/{conv_id}/billing")
TZ = ZoneInfo("America/Sao_Paulo")


class DueBody(BaseModel):
    due_date: date | None = None


class RescheduleBody(BaseModel):
    date: date


def _today() -> date:
    return datetime.now(TZ).date()


def _add_month(d: date, day: int) -> date:
    y, m = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
    return date(y, m, min(day, calendar.monthrange(y, m)[1]))


def billing_view(b: dict | None) -> dict | None:
    """Adds the colour state: on_time (green), late (red) or rescheduled (yellow)."""
    if not b or not b.get("due_date"):
        return None
    next_due, resched = date.fromisoformat(b["next_due"]), b.get("rescheduled_to")
    today = _today()
    if resched and today <= date.fromisoformat(resched):
        status, shown = "rescheduled", resched
    else:
        status, shown = ("late" if today > (date.fromisoformat(resched) if resched else next_due) else "on_time"), next_due.isoformat()
    return {**b, "status": status, "shown_date": shown}


DUE_FILTERS = ("late", "rescheduled", "today", "soon")


def due_buckets(view: dict | None) -> set[str]:
    """Which list filters a conversation's billing falls into."""
    if not view:
        return set()
    out = {view["status"]} & {"late", "rescheduled"}
    if view["status"] != "late":
        days = (date.fromisoformat(view["shown_date"]) - _today()).days
        if days == 0:
            out.add("today")
        elif 0 < days <= 3:
            out.add("soon")
    return out


def due_soon_or_late(view: dict | None, days: int = 7) -> bool:
    """Late, or due (original or rescheduled date) within the next `days` days."""
    if not view:
        return False
    return view["status"] == "late" or 0 <= (date.fromisoformat(view["shown_date"]) - _today()).days <= days

GESTAO_Q = {"status": {"$ne": "cancelled"}, "plan.due_date": {"$nin": [None, ""]}}


async def gestao_dues(keys: list[str]) -> dict[str, dict]:
    """phone key -> Gestão client with a plan due date (main or second phone)."""
    from gestao_import import client_keys
    out: dict[str, dict] = {}
    gk = {k: client_keys("", k)["phone_key"] for k in keys}  # chat keys keep the country code; Gestão keys don't
    want = [v for v in gk.values() if v]
    if want:
        by = {}
        async for g in db.gestao_clients.find({**GESTAO_Q, "$or": [{"phone_key": {"$in": want}}, {"phone2_key": {"$in": want}}]},
                                              {"phone_key": 1, "phone2_key": 1, "plan.due_date": 1, "info.no_messages": 1,
                                               "info.no_messages_until": 1, "info.no_messages_until_time": 1, "info.mute_by_reschedule": 1,
                                               "plan.combined_stack": 1}).sort("name", 1):
            for k in (g.get("phone2_key"), g.get("phone_key")):  # main phone wins
                if k:
                    by[k] = g
        out = {k: by[v] for k, v in gk.items() if v in by}
    return out


def from_gestao(g: dict, b: dict | None) -> dict:
    """The Gestão ficha is the source of the due date; a chat reschedule only holds while it is after that date."""
    due = g["plan"]["due_date"]
    resched = (b or {}).get("rescheduled_to")
    return {"due_date": due, "next_due": due, "rescheduled_to": resched if resched and resched > due else None,
            "last_paid_at": (b or {}).get("last_paid_at"), "gestao_client_id": g["_id"], "mute": g.get("info") or {},
            "combined": ((g.get("plan") or {}).get("combined_stack") or [None])[-1]}


async def attach_billing(convs: list[dict]) -> list[dict]:
    """Puts each conversation's billing (Gestão ficha first, then the contact, or the chat when it has no phone) on it."""
    keys = [c["phone_key"] for c in convs if c.get("phone_key")]
    by_key = {d["phone_key"]: d.get("billing") async for d in db.contacts.find(
        {"phone_key": {"$in": keys}, "billing": {"$exists": True}}, {"phone_key": 1, "billing": 1})} if keys else {}
    gest = await gestao_dues(keys)
    for c in convs:
        pk = c.get("phone_key")
        b = by_key.get(pk) if pk else c.get("billing")
        c["billing"] = billing_view(from_gestao(gest[pk], b) if pk in gest else b)
    return convs


async def _target(conv_id: str, create: bool = False) -> tuple[dict, str, dict]:
    conv = await db.conversations.find_one({"_id": conv_id})
    if not conv:
        raise HTTPException(404, "Conversa não encontrada")
    if conv.get("is_group"):
        raise HTTPException(400, "Grupos não têm vencimento")
    pk = conv.get("phone_key")
    if not pk:
        return conv, "conversations", {"_id": conv_id}
    if create:
        await db.contacts.bulk_write([_upsert_op(pk, conv.get("customer_name") or "", conv.get("customer_phone") or "", "conversa")])
    return conv, "contacts", {"phone_key": pk}


async def _current(conv_id: str, create: bool = False) -> tuple[str, dict, dict | None]:
    _conv, col, where = await _target(conv_id, create)
    doc = await db[col].find_one(where, {"billing": 1})
    return col, where, (doc or {}).get("billing")


async def _save(conv_id: str, col: str, where: dict, billing: dict | None) -> dict:
    await db[col].update_one(where, {"$set": {"billing": billing, "updated_at": now_iso()}})
    await notify(conv_id, "billing")
    conv = (await attach_billing([await db.conversations.find_one({"_id": conv_id})]))[0]
    return {"billing": conv["billing"]}


async def _linked(conv_id: str) -> dict | None:
    conv = await db.conversations.find_one({"_id": conv_id}, {"phone_key": 1})
    pk = (conv or {}).get("phone_key")
    return (await gestao_dues([pk])).get(pk) if pk else None


@router.put("")
async def set_due_date(conv_id: str, body: DueBody):
    """Manual edit: the only way the original due date changes; restarts the cycle from it."""
    g = await _linked(conv_id)
    if g and not body.due_date:
        raise HTTPException(400, "Este cliente tem vencimento na Gestão. Para tirar, altere a ficha do cliente.")
    if g:  # same date in the Gestão ficha and its open monthly charge
        from gestao_plan import sync_plan_charge
        d = body.due_date.isoformat()
        from gestao import fmt_val, log_history
        old = (await db.gestao_clients.find_one({"_id": g["_id"]}, {"plan.due_date": 1}))["plan"]["due_date"]
        await db.gestao_clients.update_one({"_id": g["_id"]}, {"$set": {"plan.due_date": d, "plan.due_day": body.due_date.day, "updated_at": now_iso()}})
        if old != d:
            await log_history(g["_id"], CURRENT_USER_NAME.get(), "Vencimento alterado pelo chat", [{"field": "Vencimento", "old": fmt_val("d", old), "new": fmt_val("d", d)}])
        await sync_plan_charge(g["_id"])
    col, where, _old = await _current(conv_id, create=bool(body.due_date))
    billing = None if not body.due_date else {
        "due_date": body.due_date.isoformat(), "next_due": body.due_date.isoformat(), "rescheduled_to": None, "last_paid_at": None}
    return await _save(conv_id, col, where, billing)


@router.post("/reschedule")
async def reschedule(conv_id: str, body: RescheduleBody):
    if body.date < _today():
        raise HTTPException(400, "A nova data não pode ser no passado")
    g = await _linked(conv_id)
    col, where, b = await _current(conv_id, create=bool(g))
    if g:
        b = from_gestao(g, b)
    if not b:
        raise HTTPException(400, "Defina primeiro a data de vencimento")
    combined = await _combine_months(g, body.date) if g else None
    if combined:
        g = await _linked(conv_id)
        b = from_gestao(g, b)
    if g:  # no charge or reminder for this client until the new date
        from datetime import timedelta
        until = (body.date - timedelta(days=1)).isoformat()
        info = g.get("info") or {}
        cur = info.get("no_messages_until") or ""
        # a later date extends the pause; an earlier one moves it back only when the pause came from a reschedule
        if not info.get("no_messages") and cur != until and (cur < until or cur == info.get("mute_by_reschedule")):
            await db.gestao_clients.update_one({"_id": g["_id"]}, {"$set": {"info.no_messages_until": until, "info.no_messages_until_time": None,
                                                                          "info.mute_by_reschedule": until}})
            from gestao import log_history
            await log_history(g["_id"], CURRENT_USER_NAME.get() or "", "Cobranças pausadas (reagendado no chat)",
                              [{"field": "Não receber mensagem até", "old": info.get("no_messages_until") or "", "new": until}])
    return {**await _save(conv_id, col, where, {**b, "rescheduled_to": body.date.isoformat()}), "combined": combined}


async def _combine_months(g: dict, new: date) -> dict | None:
    """Rescheduling up to (or past) the next due date: the open month's charge is added to the next month's, one charge."""
    from gestao import fmt_val, log_history
    from gestao_plan import next_due, sync_plan_charge
    c = await db.gestao_clients.find_one({"_id": g["_id"]}, {"plan": 1})
    p = c["plan"]
    nxt, day = next_due(p, p["due_date"])
    cur = await db.gestao_receivables.find_one({"plan_client_id": g["_id"], "status": "open", "due_date": p["due_date"], "sale_id": None})
    if new.isoformat() < nxt or not cur or not p.get("value_cents"):
        return None
    if not (await db.gestao_clients.update_one({"_id": g["_id"], "plan.due_date": p["due_date"]},
                                               {"$set": {"plan.due_date": nxt, "plan.due_day": day, "updated_at": now_iso()}})).modified_count:
        return None
    carried = cur["amount_cents"]
    keep = ("carried_cents", "carried_note", "discount_cents", "discount_note", "discount_by_name")
    snap = {"from": p["due_date"], "day": p.get("due_day"), "to": nxt, "rid": cur["_id"], "at": now_iso(),
            "charge": {k: cur.get(k) for k in keep if cur.get(k) is not None}}
    await db.gestao_clients.update_one({"_id": g["_id"]}, {"$push": {"plan.combined_stack": snap}})
    await db.gestao_receivables.update_one({"_id": cur["_id"], "status": "open"}, {
        "$set": {"carried_cents": carried, "carried_note": f"Inclui a mensalidade de {fmt_val('d', p['due_date'])}"},
        "$unset": {"discount_cents": "", "discount_note": "", "discount_by_name": ""}})
    await sync_plan_charge(g["_id"])
    total = carried + p["value_cents"]
    await log_history(g["_id"], CURRENT_USER_NAME.get() or "", "Reagendado para o próximo vencimento: mensalidades somadas",
                      [{"field": "Vencimento", "old": fmt_val("d", p["due_date"]), "new": fmt_val("d", nxt)},
                       {"field": "Valor da mensalidade", "old": fmt_val("value_cents", carried), "new": fmt_val("value_cents", total)}])
    return {"from": p["due_date"], "to": nxt, "amount_cents": total}


@router.post("/paid")
async def mark_paid(conv_id: str):
    """Moves the current cycle one month ahead (keeping the original day); the original date stays as is."""
    if await _linked(conv_id):
        raise HTTPException(400, "Este cliente é da Gestão: use \"Dar baixa\" no cartão da Gestão para o vencimento avançar nos dois lugares.")
    col, where, b = await _current(conv_id)
    if not b:
        raise HTTPException(400, "Defina primeiro a data de vencimento")
    nxt = _add_month(date.fromisoformat(b["next_due"]), date.fromisoformat(b["due_date"]).day)
    return await _save(conv_id, col, where, {**b, "next_due": nxt.isoformat(), "rescheduled_to": None, "last_paid_at": now_iso()})


@router.post("/uncombine")
async def uncombine(conv_id: str):
    """Undoes the last reschedule that added two months together: back to the previous due date and value."""
    from gestao import fmt_val, log_history
    from gestao_plan import sync_plan_charge
    g = await _linked(conv_id)
    c = g and await db.gestao_clients.find_one({"_id": g["_id"]}, {"plan": 1, "info": 1})
    stack = ((c or {}).get("plan") or {}).get("combined_stack") or []
    if not stack:
        raise HTTPException(400, "Não há mensalidades somadas para separar")
    last = stack[-1]
    if c["plan"].get("due_date") != last["to"] or not await db.gestao_receivables.find_one({"_id": last["rid"], "status": "open"}, {"_id": 1}):
        raise HTTPException(409, "Essa mensalidade já foi paga ou alterada; não dá para separar")
    keep = ("carried_cents", "carried_note", "discount_cents", "discount_note", "discount_by_name")
    old = last.get("charge") or {}
    await db.gestao_receivables.update_one({"_id": last["rid"], "status": "open"}, {
        "$set": old, "$unset": {k: "" for k in keep if k not in old}})
    patch = {"plan.due_date": last["from"], "plan.due_day": last.get("day") or int(last["from"][8:]), "updated_at": now_iso()}
    info = c.get("info") or {}
    unset = {}
    if info.get("mute_by_reschedule") and info.get("no_messages_until") == info["mute_by_reschedule"]:
        unset = {"info.no_messages_until": "", "info.no_messages_until_time": "", "info.mute_by_reschedule": ""}
    await db.gestao_clients.update_one({"_id": g["_id"]}, {"$set": patch, "$pop": {"plan.combined_stack": 1}, **({"$unset": unset} if unset else {})})
    await sync_plan_charge(g["_id"])
    await log_history(g["_id"], CURRENT_USER_NAME.get() or "", "Mensalidades separadas de novo (reagendamento desfeito)",
                      [{"field": "Vencimento", "old": fmt_val("d", last["to"]), "new": fmt_val("d", last["from"])}])
    col, where, b = await _current(conv_id)
    return await _save(conv_id, col, where, {**(b or {}), "rescheduled_to": None} if b else None)
