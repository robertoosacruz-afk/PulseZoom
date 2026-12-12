"""Live updates: any replica writes an event to Mongo; every replica tails it and pushes to its own SSE clients."""
import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone

from core import db

log = logging.getLogger("zapflow.realtime")
subscribers: set[asyncio.Queue] = set()
EVENT_TTL_SECONDS = 600
POLL_SECONDS = 0.4
WINDOW_SECONDS = 3  # tolerate clock skew between replicas
STREAM_SECONDS = 8  # max life of one SSE response


def event_out(d: dict) -> dict:
    return {"conv_id": d["conv_id"], "kind": d["kind"], "author": d.get("author"), "ts": d["ts"], "company_id": d.get("company_id")}


async def notify(conv_id: str, kind: str = "update", author: str | None = None) -> None:
    try:
        conv = await db.conversations.find_one({"_id": conv_id}, {"company_id": 1}) if conv_id else None
        await db.events.insert_one({"conv_id": conv_id, "kind": kind, "author": author, "ts": time.time(), "company_id": (conv or {}).get("company_id"),
                                    "expire_at": datetime.now(timezone.utc) + timedelta(seconds=EVENT_TTL_SECONDS)})
    except Exception:
        log.exception("could not record live event")


async def fanout_loop() -> None:
    seen: dict = {}
    last = time.time()
    while True:
        try:
            docs = await db.events.find({"ts": {"$gt": last - WINDOW_SECONDS}}).sort("ts", 1).to_list(1000)
            for d in docs:
                if d["_id"] in seen:
                    continue
                seen[d["_id"]] = d["ts"]
                last = max(last, d["ts"])
                ev = event_out(d)
                for q in list(subscribers):
                    if not q.full():
                        q.put_nowait(ev)
            seen = {k: v for k, v in seen.items() if v > last - WINDOW_SECONDS * 3}
        except Exception:
            log.exception("live events loop error")
        await asyncio.sleep(POLL_SECONDS)
