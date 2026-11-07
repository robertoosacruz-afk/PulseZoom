from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from core import db, new_id, now_iso

router = APIRouter(prefix="/servers")


class ServerIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    panel_url: str = Field("", max_length=500)
    login: str = Field("", max_length=200)
    password: str = Field("", max_length=200)
    dns1: str = Field("", max_length=500)
    dns2: str = Field("", max_length=500)
    apk_url: str = Field("", max_length=500)
    ntdown: str = Field("", max_length=200)
    downloader: str = Field("", max_length=200)


def server_out(doc: dict) -> dict:
    d = {**doc}
    d["id"] = d.pop("_id")
    return d


@router.get("")
async def list_servers():
    docs = await db.servers.find({}).sort("name", 1).to_list(500)
    return [server_out(d) for d in docs]


@router.post("")
async def create_server(body: ServerIn):
    doc = {"_id": new_id(), **body.model_dump(), "created_at": now_iso()}
    await db.servers.insert_one(doc)
    return server_out(doc)


@router.put("/{server_id}")
async def update_server(server_id: str, body: ServerIn):
    r = await db.servers.update_one({"_id": server_id}, {"$set": {**body.model_dump(), "updated_at": now_iso()}})
    if not r.matched_count:
        raise HTTPException(404, "Servidor não encontrado")
    return server_out(await db.servers.find_one({"_id": server_id}))


@router.delete("/{server_id}")
async def delete_server(server_id: str):
    r = await db.servers.delete_one({"_id": server_id})
    if not r.deleted_count:
        raise HTTPException(404, "Servidor não encontrado")
    return {"ok": True}
