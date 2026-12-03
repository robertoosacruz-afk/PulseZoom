"""Brand shown in the app (name + logo), editable by admins; the logo is public so the login page can show it."""

import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core import db, now_iso
from storage import PREVIEWABLE_IMAGES, open_stream, save_file

DEFAULT_NAME = "Pulse Zoom"
MAX_LOGO = 5 * 1024 * 1024
BRAND = {"name": DEFAULT_NAME, "custom": False}

public_router = APIRouter(prefix="/api")


def admin_router(admin_dep) -> APIRouter:
    r = APIRouter(prefix="/api/branding", dependencies=[Depends(admin_dep)])

    @r.put("")
    async def set_name(body: BrandIn):
        name = body.name.strip() or DEFAULT_NAME
        await db.settings.update_one({"_id": "branding"}, {"$set": {"name": name, "updated_at": now_iso()}}, upsert=True)
        BRAND.update(name=name, custom=name != DEFAULT_NAME)
        return await get_branding()

    @r.post("/logo")
    async def set_logo(file: UploadFile = File(...)):
        if file.content_type not in PREVIEWABLE_IMAGES:
            raise HTTPException(400, "Envie uma imagem PNG, JPG, WEBP ou GIF")
        raw = await file.read(MAX_LOGO + 1)
        if len(raw) > MAX_LOGO:
            raise HTTPException(413, "Logo maior que 5 MB")
        att = await save_file(raw, file.filename or "logo.png", file.content_type)
        await db.settings.update_one({"_id": "branding"}, {"$set": {"logo_file_id": att["file_id"], "updated_at": now_iso()}}, upsert=True)
        return await get_branding()

    @r.delete("/logo")
    async def reset_logo():
        await db.settings.update_one({"_id": "branding"}, {"$unset": {"logo_file_id": ""}})
        return await get_branding()

    return r


class BrandIn(BaseModel):
    name: str = Field(max_length=40)


async def load_brand() -> None:
    doc = await db.settings.find_one({"_id": "branding"}) or {}
    name = doc.get("name") or DEFAULT_NAME
    BRAND.update(name=name, custom=name != DEFAULT_NAME)


@public_router.get("/branding")
async def get_branding():
    doc = await db.settings.find_one({"_id": "branding"}) or {}
    logo = doc.get("logo_file_id")
    return {"name": doc.get("name") or DEFAULT_NAME, "logo_url": f"/api/branding/logo/{logo}" if logo else None}


@public_router.get("/branding/logo/{file_id}")
async def get_logo(file_id: str):
    doc = await db.settings.find_one({"_id": "branding"}) or {}
    if doc.get("logo_file_id") != file_id:
        raise HTTPException(404, "Logo não encontrada")
    record = await db.files.find_one({"_id": file_id})
    if not record:
        raise HTTPException(404, "Logo não encontrada")
    resp = await asyncio.to_thread(open_stream, record["storage_path"])
    return StreamingResponse(resp.iter_content(chunk_size=256 * 1024), media_type=record["content_type"],
                             headers={"Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff"})
