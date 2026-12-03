"""Brand shown in the app (name + logo), editable by admins; the logo is public so the login page can show it."""

import asyncio
import io
from json import dumps as json_dumps

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response, StreamingResponse
from PIL import Image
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
    return {"name": doc.get("name") or DEFAULT_NAME, "logo_url": f"/api/branding/logo/{logo}" if logo else None,
            "icon_url": f"/api/branding/icon/{logo}/192.png" if logo else None}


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


_ICONS: dict = {}


def _square_icon(raw: bytes, size: int, maskable: bool) -> bytes:
    """Logo centred on a square dark tile, the shape phones expect for app icons."""
    logo = Image.open(io.BytesIO(raw)).convert("RGBA")
    box = int(size * (0.62 if maskable else 0.86))
    logo.thumbnail((box, box), Image.LANCZOS)
    tile = Image.new("RGBA", (size, size), (10, 13, 20, 255))
    tile.alpha_composite(logo, ((size - logo.width) // 2, (size - logo.height) // 2))
    out = io.BytesIO()
    tile.convert("RGB").save(out, "PNG", optimize=True)
    return out.getvalue()


@public_router.get("/branding/icon/{file_id}/{size}.png")
async def get_icon(file_id: str, size: int, maskable: bool = False):
    if size not in (180, 192, 512):
        raise HTTPException(404)
    doc = await db.settings.find_one({"_id": "branding"}) or {}
    record = await db.files.find_one({"_id": file_id}) if doc.get("logo_file_id") == file_id else None
    if not record:
        raise HTTPException(404, "Logo não encontrada")
    key = (file_id, size, maskable)
    if key not in _ICONS:
        resp = await asyncio.to_thread(open_stream, record["storage_path"])
        raw = await asyncio.to_thread(lambda: resp.content)
        _ICONS[key] = await asyncio.to_thread(_square_icon, raw, size, maskable)
    return Response(_ICONS[key], media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@public_router.get("/branding/manifest.json")
async def manifest():
    """Install metadata for phones: the client's own name and logo once they set them."""
    doc = await db.settings.find_one({"_id": "branding"}) or {}
    name, logo = doc.get("name") or DEFAULT_NAME, doc.get("logo_file_id")
    if logo:
        base = f"/api/branding/icon/{logo}"
        icons = [{"src": f"{base}/192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                 {"src": f"{base}/512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
                 {"src": f"{base}/512.png?maskable=true", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]
    else:
        icons = [{"src": "/logo192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                 {"src": "/logo512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
                 {"src": "/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]
    body = {"id": "/", "name": f"{name} | Multi-Atendimento", "short_name": name[:12], "lang": "pt-BR",
            "description": "Atendimento compartilhado do WhatsApp para a sua equipe.", "start_url": "/?source=app",
            "scope": "/", "display": "standalone", "orientation": "portrait", "background_color": "#0A0D14",
            "theme_color": "#0A0D14", "icons": icons}
    return Response(json_dumps(body), media_type="application/manifest+json", headers={"Cache-Control": "no-cache"})
