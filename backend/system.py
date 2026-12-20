"""Self-hosted install info: installed version, last update date, release notes and the daily check-in with the seller."""

import asyncio
import logging
import os
from pathlib import Path

import requests
from fastapi import APIRouter, Depends

from core import db, new_id, now_iso
import branding

BASE = Path(__file__).parent
log = logging.getLogger("zapflow")


def _read_version() -> str | None:
    f = BASE / "VERSION"
    return f.read_text().strip() if f.exists() else None


def _conf() -> dict:
    f = BASE / "atualizacao.conf"
    if not f.exists():
        return {}
    return dict(line.split("=", 1) for line in f.read_text().splitlines() if "=" in line)


async def record_version() -> None:
    """On start: notes the moment a new version first runs."""
    v = _read_version()
    if not v:
        return
    doc = await db.settings.find_one({"_id": "install"}) or {}
    patch = {} if doc.get("install_id") else {"install_id": new_id()}
    if doc.get("version") != v:
        patch.update(version=v, previous=doc.get("version"), updated_at=now_iso(), notes="")
    if patch:
        await db.settings.update_one({"_id": "install"}, {"$set": patch}, upsert=True)


def _post_checkin(conf: dict, payload: dict) -> dict:
    r = requests.post(f"{conf['UPDATE_URL'].rstrip('/')}/api/releases/heartbeat", json=payload, timeout=30,
                      headers={"Authorization": f"Bearer {conf['UPDATE_TOKEN']}"})
    r.raise_for_status()
    return r.json()


async def checkin_once() -> None:
    conf, doc = _conf(), await db.settings.find_one({"_id": "install"}) or {}
    if not (conf.get("UPDATE_URL") and conf.get("UPDATE_TOKEN") and doc.get("install_id")):
        return
    payload = {"install_id": doc["install_id"], "domain": os.environ.get("FRONTEND_URL", ""), "brand": branding.BRAND["name"],
               "version": doc.get("version"), "updated_at": doc.get("updated_at"),
               "users": await db.users.count_documents({"status": "approved"})}
    res = await asyncio.to_thread(_post_checkin, conf, payload)
    import edition
    await edition.set_full(bool(res.get("full")))
    await db.settings.update_one({"_id": "install"}, {"$set": {"notes": res.get("notes") or "", "latest": res.get("latest"),
                                                               "checked_at": now_iso()}})


async def checkin_loop() -> None:
    if not _read_version():
        return
    await asyncio.sleep(60)
    while True:
        try:
            await checkin_once()
        except Exception as e:  # the seller's server being down must never affect the client's app
            log.warning("update check-in failed: %s", e)
        await asyncio.sleep(30 * 60)  # also how fast a "Sistema completo" switch in the seller's panel takes effect


def router(admin_dep) -> APIRouter:
    r = APIRouter(prefix="/api/system", dependencies=[Depends(admin_dep)])

    @r.get("/version")
    async def version():
        doc = await db.settings.find_one({"_id": "install"}) or {}
        if not _read_version():
            return {"version": None}
        return {k: doc.get(k) for k in ("version", "previous", "updated_at", "notes", "latest", "checked_at")}

    return r
