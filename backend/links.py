import ipaddress
import socket
from urllib.parse import urlparse

import requests
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool

from core import db, new_id, now_iso

router = APIRouter(prefix="/links")


class LinkIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    url: str = Field(min_length=4, max_length=1000)

    @field_validator("url")
    @classmethod
    def normalize(cls, v: str) -> str:
        v = v.strip()
        if "://" not in v:
            v = "https://" + v
        p = urlparse(v)
        if p.scheme not in ("http", "https") or not p.hostname:
            raise ValueError("Link inválido")
        return v


def _public_host(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return False
    return all(ipaddress.ip_address(i[4][0]).is_global for i in infos)


def _embeddable(url: str) -> bool:
    """Best effort: can this page be shown inside our (https) page in an iframe?"""
    p = urlparse(url)
    if p.scheme != "https" or not _public_host(p.hostname):
        return False
    try:
        r = requests.get(url, timeout=6, allow_redirects=True, stream=True, headers={"User-Agent": "Mozilla/5.0 PulseZoom"})
        r.close()
    except requests.RequestException:
        return True  # unknown: let the browser try
    if urlparse(r.url).scheme != "https":
        return False
    if r.headers.get("x-frame-options", "").strip().lower() in ("deny", "sameorigin"):
        return False
    csp = r.headers.get("content-security-policy", "").lower()
    for part in csp.split(";"):
        part = part.strip()
        if part.startswith("frame-ancestors"):
            sources = part.split()[1:]
            return "*" in sources or "https:" in sources
    return True


def link_out(doc: dict) -> dict:
    d = {**doc}
    d["id"] = d.pop("_id")
    return d


@router.get("")
async def list_links():
    return [link_out(d) for d in await db.links.find({}).sort("name", 1).to_list(500)]


@router.post("")
async def create_link(body: LinkIn):
    doc = {"_id": new_id(), **body.model_dump(), "embeddable": await run_in_threadpool(_embeddable, body.url),
           "created_at": now_iso()}
    await db.links.insert_one(doc)
    return link_out(doc)


@router.put("/{link_id}")
async def update_link(link_id: str, body: LinkIn):
    patch = {**body.model_dump(), "embeddable": await run_in_threadpool(_embeddable, body.url), "updated_at": now_iso()}
    r = await db.links.update_one({"_id": link_id}, {"$set": patch})
    if not r.matched_count:
        raise HTTPException(404, "Link não encontrado")
    return link_out(await db.links.find_one({"_id": link_id}))


@router.delete("/{link_id}")
async def delete_link(link_id: str):
    r = await db.links.delete_one({"_id": link_id})
    if not r.deleted_count:
        raise HTTPException(404, "Link não encontrado")
    return {"ok": True}
