"""Bulk banner sends: progress, pause / resume and cancel over the WhatsApp outbox queue."""
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException

from core import db, new_id, now_iso

router = APIRouter(prefix="/broadcasts")
ACTIVE = ("running", "paused")


def spacing() -> timedelta:
    return timedelta(milliseconds=5000 + secrets.randbelow(5001))


def personalize(caption: str, conv: dict) -> str:
    name = (conv.get("customer_name") or "").strip()
    due = conv["billing"]["shown_date"].split("-")
    return (caption.replace("{primeiro_nome}", name.split()[0] if name else "")
            .replace("{nome}", name).replace("{vencimento}", "/".join(reversed(due))))


async def start_broadcast(banner: dict, total: int, caption: str, user: dict) -> dict:
    if await db.broadcasts.find_one({"banner_id": banner["_id"], "status": {"$in": list(ACTIVE)}}, {"_id": 1}):
        raise HTTPException(409, "Este banner já está sendo enviado em massa. Aguarde terminar, pause ou cancele.")
    doc = {"_id": new_id(), "banner_id": banner["_id"], "banner_title": banner.get("title"), "total": total, "caption": caption,
           "status": "running", "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso()}
    await db.broadcasts.insert_one(doc)
    return doc


async def _counts(bid: str) -> dict:
    out = {"sent": 0, "failed": 0, "pending": 0, "paused": 0, "cancelled": 0}
    async for r in db.wa_outbox.aggregate([{"$match": {"broadcast_id": bid}}, {"$group": {"_id": "$status", "n": {"$sum": 1}}}]):
        key = {"queued": "pending", "sending": "pending"}.get(r["_id"], r["_id"])
        if key in out:
            out[key] += r["n"]
    return out


async def broadcast_out(d: dict) -> dict:
    c = await _counts(d["_id"])
    if d["status"] == "running" and not c["pending"] and not c["paused"]:
        d["status"] = "done"
        await db.broadcasts.update_one({"_id": d["_id"]}, {"$set": {"status": "done", "finished_at": now_iso()}})
    return {"id": d["_id"], **{k: d.get(k) for k in ("banner_id", "banner_title", "total", "status", "created_by_name", "created_at")}, **c}


async def _get(bid: str, statuses: tuple) -> dict:
    d = await db.broadcasts.find_one({"_id": bid})
    if not d:
        raise HTTPException(404, "Envio em massa não encontrado")
    if d["status"] not in statuses:
        raise HTTPException(409, "Este envio em massa não pode ser alterado agora")
    return d


@router.get("")
async def list_broadcasts():
    return [await broadcast_out(d) for d in await db.broadcasts.find().sort("created_at", -1).to_list(10)]


@router.get("/{bid}/report")
async def report(bid: str):
    """Per-customer outcome: pending, paused, cancelled, failed, sent, delivered (received) or read."""
    d = await db.broadcasts.find_one({"_id": bid})
    if not d:
        raise HTTPException(404, "Envio em massa não encontrado")
    jobs = await db.wa_outbox.find({"broadcast_id": bid}, {"message_id": 1, "conversation_id": 1, "status": 1}).to_list(20000)
    msgs = {m["_id"]: m for m in await db.messages.find({"_id": {"$in": [j["message_id"] for j in jobs]}}, {"delivery": 1}).to_list(20000)}
    convs = {c["_id"]: c for c in await db.conversations.find({"_id": {"$in": [j["conversation_id"] for j in jobs]}},
                                                              {"customer_name": 1, "customer_phone": 1}).to_list(20000)}
    items = []
    for j in jobs:
        st = {"queued": "pending", "sending": "pending"}.get(j["status"], j["status"])
        if st == "sent":
            st = (msgs.get(j["message_id"]) or {}).get("delivery") or "sent"
        c = convs.get(j["conversation_id"]) or {}
        items.append({"conversation_id": j["conversation_id"], "name": c.get("customer_name"), "phone": c.get("customer_phone"), "status": st})
    counts: dict[str, int] = {}
    for i in items:
        counts[i["status"]] = counts.get(i["status"], 0) + 1
    return {"id": bid, "banner_title": d.get("banner_title"), "total": d.get("total"), "counts": counts, "items": items}


@router.post("/{bid}/pause")
async def pause(bid: str):
    d = await _get(bid, ("running",))
    await db.wa_outbox.update_many({"broadcast_id": bid, "status": "queued"}, {"$set": {"status": "paused"}})
    await db.broadcasts.update_one({"_id": bid}, {"$set": {"status": "paused"}})
    return await broadcast_out({**d, "status": "paused"})


@router.post("/{bid}/resume")
async def resume(bid: str):
    d = await _get(bid, ("paused",))
    at = datetime.now(timezone.utc)
    async for job in db.wa_outbox.find({"broadcast_id": bid, "status": "paused"}, {"_id": 1}).sort("created_at", 1):
        await db.wa_outbox.update_one({"_id": job["_id"]}, {"$set": {"status": "queued", "created_at": at.isoformat()}})
        at += spacing()
    await db.broadcasts.update_one({"_id": bid}, {"$set": {"status": "running"}})
    return await broadcast_out({**d, "status": "running"})


@router.post("/{bid}/cancel")
async def cancel(bid: str):
    """Stops the rest; messages that never left are removed from their chats."""
    d = await _get(bid, ACTIVE)
    left = await db.wa_outbox.find({"broadcast_id": bid, "status": {"$in": ["queued", "paused"]}}, {"message_id": 1}).to_list(20000)
    for j in left:
        r = await db.wa_outbox.update_one({"_id": j["_id"], "status": {"$in": ["queued", "paused"]}}, {"$set": {"status": "cancelled"}})
        if r.modified_count:
            await db.messages.delete_one({"_id": j["message_id"]})
    await db.broadcasts.update_one({"_id": bid}, {"$set": {"status": "cancelled", "finished_at": now_iso()}})
    return await broadcast_out({**d, "status": "cancelled"})
