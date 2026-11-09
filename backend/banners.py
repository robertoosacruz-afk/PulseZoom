"""Marketing banners the team can download or send to customers."""
from fastapi import APIRouter, HTTPException

from core import db, new_id, now_iso
from storage import drop_file

router = APIRouter(prefix="/banners")


def banner_out(d: dict) -> dict:
    return {"id": d["_id"], **{k: d.get(k) for k in ("title", "image", "created_by_name", "created_at")}}


async def create_banner(title: str, image: dict, user: dict) -> dict:
    doc = {"_id": new_id(), "title": title, "image": image,
           "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso()}
    await db.banners.insert_one(doc)
    return banner_out(doc)


async def get_banner(banner_id: str) -> dict:
    d = await db.banners.find_one({"_id": banner_id})
    if not d:
        raise HTTPException(404, "Banner não encontrado")
    return d


@router.get("")
async def list_banners():
    return [banner_out(d) for d in await db.banners.find().sort("created_at", -1).to_list(1000)]


@router.delete("/{banner_id}")
async def delete_banner(banner_id: str):
    d = await db.banners.find_one_and_delete({"_id": banner_id})
    if not d:
        raise HTTPException(404, "Banner não encontrado")
    await drop_file(d["image"]["file_id"])
    return {"ok": True}
