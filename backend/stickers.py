"""Team sticker library: images or ZIP packs turned into WhatsApp-ready 512x512 WebP stickers."""
import asyncio
import zipfile
from io import BytesIO

from fastapi import APIRouter, HTTPException
from PIL import Image, ImageSequence
from pydantic import BaseModel, Field

from core import db, new_id, now_iso
from storage import drop_file, save_file

router = APIRouter(prefix="/stickers")
IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".gif")
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_ZIP_TOTAL = 300 * 1024 * 1024
MAX_PER_BATCH = 300
MAX_FRAMES = 120
DEFAULT_PACK = "Geral"


def _frame(f: Image.Image) -> Image.Image:
    fr = f.convert("RGBA")
    fr.thumbnail((512, 512))
    canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    canvas.paste(fr, ((512 - fr.width) // 2, (512 - fr.height) // 2), fr)
    return canvas


def to_sticker(raw: bytes) -> tuple[bytes, bool]:
    """(webp bytes, animated) sized to WhatsApp's sticker limits (100 KB static, 500 KB animated)."""
    img = Image.open(BytesIO(raw))
    frames, durations = [], []
    for f in ImageSequence.Iterator(img):
        frames.append(_frame(f))
        durations.append(f.info.get("duration") or 100)
        if len(frames) >= MAX_FRAMES:
            break
    animated = len(frames) > 1
    limit = 500_000 if animated else 100_000
    out = b""
    for q in (85, 65, 45, 25):
        buf = BytesIO()
        if animated:
            frames[0].save(buf, "WEBP", save_all=True, append_images=frames[1:], duration=durations, loop=0, quality=q)
        else:
            frames[0].save(buf, "WEBP", quality=q)
        out = buf.getvalue()
        if len(out) <= limit:
            break
    return out, animated


def expand(name: str, data: bytes) -> tuple[list[tuple[str, bytes]], int]:
    """((name, image bytes) for one image or every image inside a ZIP, count of entries ignored)."""
    if not data.startswith(b"PK\x03\x04"):
        return [(name, data)], 0
    items, total, ignored = [], 0, 0
    try:
        with zipfile.ZipFile(BytesIO(data)) as z:
            for info in z.infolist():
                n = info.filename
                if info.is_dir() or "__MACOSX" in n or n.rsplit("/", 1)[-1].startswith("."):
                    continue
                if not n.lower().endswith(IMAGE_EXTS) or info.file_size > MAX_IMAGE_BYTES:
                    ignored += 1
                    continue
                total += info.file_size
                if total > MAX_ZIP_TOTAL or len(items) >= MAX_PER_BATCH:
                    break
                items.append((n.rsplit("/", 1)[-1], z.read(info)))
    except zipfile.BadZipFile:
        raise HTTPException(400, "Arquivo ZIP inválido")
    return items, ignored


def sticker_out(d: dict) -> dict:
    return {"id": d["_id"], "name": d.get("name"), "file_id": d["file_id"], "animated": d.get("animated", False),
            "pack": d.get("pack") or DEFAULT_PACK, "use_count": d.get("use_count", 0),
            "created_by_name": d.get("created_by_name"), "created_at": d.get("created_at")}


class MoveBody(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=MAX_PER_BATCH)
    pack: str = Field(min_length=1, max_length=40)


@router.post("/move")
async def move_stickers(body: MoveBody):
    pack = body.pack.strip()
    if not pack:
        raise HTTPException(422, "Informe o nome da pasta")
    r = await db.stickers.update_many({"_id": {"$in": body.ids}}, {"$set": {"pack": pack}})
    return {"moved": r.modified_count, "pack": pack}


async def add_stickers(files: list[tuple[str, bytes]], user: dict) -> dict:
    items, ignored = [], 0
    for name, data in files:
        found, n = expand(name, data)
        items += found
        ignored += n
    if not items:
        raise HTTPException(400, "Nenhuma imagem encontrada (use PNG, JPG, WEBP, GIF ou um ZIP com elas)")
    added, skipped = [], ignored
    for name, data in items[:MAX_PER_BATCH]:
        try:
            webp, animated = await asyncio.to_thread(to_sticker, data)
        except (OSError, ValueError, Image.DecompressionBombError):
            skipped += 1
            continue
        base = name.rsplit(".", 1)[0][:80] or "figurinha"
        att = await save_file(webp, base + ".webp", "image/webp", uploaded_by=str(user["_id"]))
        doc = {"_id": new_id(), "name": base, "file_id": att["file_id"], "animated": animated, "pack": DEFAULT_PACK, "use_count": 0,
               "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso()}
        await db.stickers.insert_one(doc)
        added.append(sticker_out(doc))
    if not added:
        raise HTTPException(400, "Nenhuma imagem pôde ser convertida em figurinha")
    return {"added": added, "skipped": skipped}


@router.get("")
async def list_stickers():
    return [sticker_out(d) for d in await db.stickers.find().sort("created_at", -1).to_list(2000)]


@router.delete("/{sticker_id}")
async def delete_sticker(sticker_id: str):
    d = await db.stickers.find_one_and_delete({"_id": sticker_id})
    if not d:
        raise HTTPException(404, "Figurinha não encontrada")
    await drop_file(d["file_id"])
    return {"ok": True}
