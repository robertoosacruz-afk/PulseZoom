"""Phone / browser notifications (Web Push) for new customer messages."""
import asyncio
import json
import logging
import os

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pywebpush import WebPushException, webpush

from core import db, new_id, now_iso

log = logging.getLogger("zapflow.push")


class SubIn(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: dict


class UnsubIn(BaseModel):
    endpoint: str = Field(max_length=1000)


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/push")

    @r.get("/key")
    async def key():
        return {"public_key": os.environ["VAPID_PUBLIC_KEY"]}

    @r.post("/subscribe")
    async def subscribe(body: SubIn, user=Depends(approved_user)):
        await db.push_subs.update_one({"endpoint": body.endpoint}, {"$set": {"user_id": user["_id"], "keys": body.keys, "updated_at": now_iso()},
                                                                   "$setOnInsert": {"_id": new_id(), "created_at": now_iso()}}, upsert=True)
        return {"ok": True}

    @r.post("/unsubscribe")
    async def unsubscribe(body: UnsubIn, user=Depends(approved_user)):
        await db.push_subs.delete_one({"endpoint": body.endpoint, "user_id": user["_id"]})
        return {"ok": True}

    @r.post("/test")
    async def test(user=Depends(approved_user)):
        n = await send_to_users([user["_id"]], {"title": "Pulse Zoom", "body": "Notificações ativadas neste aparelho.", "url": "/", "tag": "pz-test"})
        return {"sent": n}

    return r


def _push(sub: dict, payload: dict) -> int | None:
    try:
        webpush({"endpoint": sub["endpoint"], "keys": sub["keys"]}, json.dumps(payload), vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
                vapid_claims={"sub": os.environ["VAPID_SUBJECT"]}, ttl=3600)
        return 201
    except WebPushException as e:
        return getattr(e.response, "status_code", 0)
    except Exception:
        log.exception("push failed")
        return 0


async def send_to_users(user_ids: list[str], payload: dict) -> int:
    sent = 0
    async for sub in db.push_subs.find({"user_id": {"$in": user_ids}}):
        code = await asyncio.to_thread(_push, sub, payload)
        if code in (404, 410):  # this phone/browser turned notifications off: forget it
            await db.push_subs.delete_one({"_id": sub["_id"]})
        sent += code == 201
    return sent


async def notify_new_message(conv: dict, text: str) -> None:
    """The conversation's attendant, or the whole team while nobody took it."""
    try:
        if conv.get("assigned_to"):
            ids = [conv["assigned_to"]]
        else:
            ids = [u["_id"] async for u in db.users.find({"status": {"$nin": ["pending", "blocked"]}, "invited": {"$ne": True}}, {"_id": 1})]
        if ids:
            await send_to_users(ids, {"title": conv.get("customer_name") or "Nova mensagem", "body": (text or "Nova mensagem")[:140],
                                      "url": f"/?c={conv['_id']}", "tag": f"conv-{conv['_id']}"})
    except Exception:
        log.exception("new-message push failed")
