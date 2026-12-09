"""Response time per customer contact: each time a customer writes after the team answered, a new wait starts."""
from datetime import datetime, timedelta, timezone

from core import db, new_id, now_iso

GREET_GAP = timedelta(hours=2)  # the greeting goes out only on a fresh contact, not mid-conversation


async def start_wait(conv: dict, at: str) -> bool:
    """Marks the conversation as waiting (if it was not already). True when a new contact/wait started."""
    reopened = conv.get("status") == "resolved"  # a resolved chat that comes back is always a new contact
    res = await db.conversations.update_one({"_id": conv["_id"], **({} if reopened else {"waiting_since": None})}, {"$set": {"waiting_since": at}})
    if not res.modified_count:
        return False
    if reopened:  # closed without a reply: that old wait is not counted
        await db.response_waits.update_many({"conversation_id": conv["_id"], "responded_at": None}, {"$set": {"responded_at": at, "closed": True}})
    await db.response_waits.insert_one({"_id": new_id(), "conversation_id": conv["_id"], "customer_name": conv.get("customer_name"),
                                        "started_at": at, "assigned_to": conv.get("assigned_to"), "responded_at": None})
    return True


def is_fresh_contact(conv: dict) -> bool:
    """Before this message: a new chat, a resolved one, or quiet for 2h+."""
    if not conv.get("last_message") or conv.get("status") == "resolved":
        return True
    try:
        return datetime.fromisoformat(conv["last_message_at"]) < datetime.now(timezone.utc) - GREET_GAP
    except (KeyError, TypeError, ValueError):
        return True


async def end_wait(conv_id: str, responder_id: str | None, responder_name: str) -> None:
    """A person answered (Pulse Zoom or the phone): closes the open wait. Automatic messages never call this."""
    conv = await db.conversations.find_one_and_update({"_id": conv_id, "waiting_since": {"$ne": None}}, {"$set": {"waiting_since": None}})
    if not conv:
        return
    w = await db.response_waits.find_one({"conversation_id": conv_id, "responded_at": None}, sort=[("started_at", -1)])
    if not w:
        return
    at = now_iso()
    secs = max(0.0, (datetime.fromisoformat(at) - datetime.fromisoformat(w["started_at"])).total_seconds())
    await db.response_waits.update_many({"conversation_id": conv_id, "responded_at": None},
                                        {"$set": {"responded_at": at, "responder_id": responder_id, "responder_name": responder_name}})
    await db.response_waits.update_one({"_id": w["_id"]}, {"$set": {"seconds": secs}})


def period_start(period: str, tz) -> str:
    """Calendar periods in the shop's timezone: today, this week (from Monday), this month (from the 1st)."""
    local = datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "week":
        local -= timedelta(days=local.weekday())
    elif period == "month":
        local = local.replace(day=1)
    return local.astimezone(timezone.utc).isoformat()


async def response_report(period: str, tz, alert_minutes: int) -> dict:
    since = period_start(period, tz)
    rows = await db.response_waits.find({"started_at": {"$gte": since}, "seconds": {"$ne": None}},
                                        {"seconds": 1, "responder_id": 1, "responder_name": 1}).to_list(50000)
    waiting = await db.conversations.count_documents({"waiting_since": {"$ne": None}, "status": {"$ne": "resolved"},
                                                      "merged_into": None, "is_group": {"$ne": True}})
    limit = alert_minutes * 60
    agents: dict[str, dict] = {}
    for r in rows:
        a = agents.setdefault(r.get("responder_id") or r.get("responder_name") or "?", {"name": r.get("responder_name") or "—", "n": 0, "total": 0.0, "slow": 0, "max": 0.0})
        a["n"] += 1
        a["total"] += r["seconds"]
        a["max"] = max(a["max"], r["seconds"])
        a["slow"] += r["seconds"] > limit
    total = sum(r["seconds"] for r in rows)
    out = [{"name": a["name"], "responses": a["n"], "avg_min": round(a["total"] / a["n"] / 60, 1), "max_min": round(a["max"] / 60, 1),
            "slow": a["slow"]} for a in agents.values()]
    return {"period": period, "responses": len(rows), "avg_min": round(total / len(rows) / 60, 1) if rows else 0.0,
            "slow": sum(1 for r in rows if r["seconds"] > limit), "waiting": waiting, "alert_minutes": alert_minutes,
            "by_agent": sorted(out, key=lambda x: -x["avg_min"])}
