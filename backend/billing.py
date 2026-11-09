"""Customer due dates: green when on time, red when late, yellow while a rescheduled date holds."""
import calendar
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from contacts import _upsert_op
from core import db, now_iso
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

async def attach_billing(convs: list[dict]) -> list[dict]:
    """Puts each conversation's billing (stored on the contact, or on the chat when it has no phone) on it."""
    keys = [c["phone_key"] for c in convs if c.get("phone_key")]
    by_key = {d["phone_key"]: d.get("billing") async for d in db.contacts.find(
        {"phone_key": {"$in": keys}, "billing": {"$exists": True}}, {"phone_key": 1, "billing": 1})} if keys else {}
    for c in convs:
        c["billing"] = billing_view(by_key.get(c.get("phone_key")) if c.get("phone_key") else c.get("billing"))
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
    return {"billing": billing_view(billing)}


@router.put("")
async def set_due_date(conv_id: str, body: DueBody):
    """Manual edit: the only way the original due date changes; restarts the cycle from it."""
    col, where, _old = await _current(conv_id, create=bool(body.due_date))
    billing = None if not body.due_date else {
        "due_date": body.due_date.isoformat(), "next_due": body.due_date.isoformat(), "rescheduled_to": None, "last_paid_at": None}
    return await _save(conv_id, col, where, billing)


@router.post("/reschedule")
async def reschedule(conv_id: str, body: RescheduleBody):
    if body.date < _today():
        raise HTTPException(400, "A nova data não pode ser no passado")
    col, where, b = await _current(conv_id)
    if not b:
        raise HTTPException(400, "Defina primeiro a data de vencimento")
    return await _save(conv_id, col, where, {**b, "rescheduled_to": body.date.isoformat()})


@router.post("/paid")
async def mark_paid(conv_id: str):
    """Moves the current cycle one month ahead (keeping the original day); the original date stays as is."""
    col, where, b = await _current(conv_id)
    if not b:
        raise HTTPException(400, "Defina primeiro a data de vencimento")
    nxt = _add_month(date.fromisoformat(b["next_due"]), date.fromisoformat(b["due_date"]).day)
    return await _save(conv_id, col, where, {**b, "next_due": nxt.isoformat(), "rescheduled_to": None, "last_paid_at": now_iso()})
