"""Phone / browser notifications (Web Push) for new customer messages."""
import asyncio
import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pywebpush import WebPushException, webpush

from core import db, new_id, now_iso, raw_db

log = logging.getLogger("zapflow.push")


_KEYS: dict = {}
# Pushes never use the shared thread pool (WhatsApp backup/restore, media) and never pile up: 2 at a time, 10 s max each.
_POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="push")
_SEM = asyncio.Semaphore(4)


async def vapid() -> dict:
    """VAPID keys: from the environment, or generated once and kept in the database (VPS installs)."""
    if not _KEYS:
        if os.environ.get("VAPID_PUBLIC_KEY") and os.environ.get("VAPID_PRIVATE_KEY"):
            _KEYS.update(pub=os.environ["VAPID_PUBLIC_KEY"], priv=os.environ["VAPID_PRIVATE_KEY"])
        else:
            doc = await raw_db.app_secrets.find_one({"_id": "vapid"})
            if not doc:
                import base64
                from cryptography.hazmat.primitives import serialization
                from py_vapid import Vapid01
                v = Vapid01()
                v.generate_keys()
                b = lambda x: base64.urlsafe_b64encode(x).decode().rstrip("=")  # noqa: E731
                doc = {"_id": "vapid", "pub": b(v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)),
                       "priv": b(v.private_key.private_numbers().private_value.to_bytes(32, "big"))}
                await raw_db.app_secrets.update_one({"_id": "vapid"}, {"$setOnInsert": doc}, upsert=True)
                doc = await raw_db.app_secrets.find_one({"_id": "vapid"})
            _KEYS.update(pub=doc["pub"], priv=doc["priv"])
        _KEYS["sub"] = os.environ.get("VAPID_SUBJECT") or f"mailto:admin@{os.environ.get('DOMAIN') or 'pulsezoom.online'}"
    return _KEYS


class SubIn(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: dict


class UnsubIn(BaseModel):
    endpoint: str = Field(max_length=1000)


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/push")

    @r.get("/key")
    async def key():
        return {"public_key": (await vapid())["pub"]}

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


def _push(sub: dict, payload: dict, keys: dict) -> int | None:
    try:
        webpush({"endpoint": sub["endpoint"], "keys": sub["keys"]}, json.dumps(payload), vapid_private_key=keys["priv"],
                vapid_claims={"sub": keys["sub"]}, ttl=3600, timeout=10)
        return 201
    except WebPushException as e:
        return getattr(e.response, "status_code", 0)
    except Exception:
        log.exception("push failed")
        return 0


async def send_to_users(user_ids: list[str], payload: dict) -> int:
    sent, keys = 0, await vapid()
    async for sub in db.push_subs.find({"user_id": {"$in": user_ids}}):
        code = await asyncio.get_running_loop().run_in_executor(_POOL, _push, sub, payload, keys)
        if code in (404, 410):  # this phone/browser turned notifications off: forget it
            await db.push_subs.delete_one({"_id": sub["_id"]})
        sent += code == 201
    return sent


async def notify_new_message(conv: dict, text: str) -> None:
    """The conversation's attendant, or the whole team while nobody took it. Skipped (not queued) when pushes are backed up."""
    if _SEM.locked():
        return
    async with _SEM:
        await _notify(conv, text)


async def _notify(conv: dict, text: str) -> None:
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
