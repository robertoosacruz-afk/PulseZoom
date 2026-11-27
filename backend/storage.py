import asyncio
import os

import requests

from core import db, new_id, now_iso

STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "zapflow"
MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024  # WhatsApp's own limit for documents

_storage_key = None


def init_storage(force: bool = False) -> str:
    global _storage_key
    if _storage_key and not force:
        return _storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": os.environ.get("EMERGENT_LLM_KEY")}, timeout=30)
    resp.raise_for_status()
    _storage_key = resp.json()["storage_key"]
    return _storage_key


def _put(path: str, data, content_type: str) -> dict:
    for attempt in range(3):
        if hasattr(data, "seek"):
            data.seek(0)
        resp = requests.put(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": init_storage(force=attempt > 0), "Content-Type": content_type},
            data=data,
            timeout=1800,
        )
        if resp.status_code != 404 and resp.status_code < 500:
            break
    resp.raise_for_status()
    return resp.json()


def open_stream(path: str) -> requests.Response:
    for attempt in range(2):
        resp = requests.get(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": init_storage(force=attempt > 0)},
            stream=True,
            timeout=120,
        )
        if resp.status_code != 404:
            break
    resp.raise_for_status()
    return resp


PREVIEWABLE_IMAGES = {"image/jpeg", "image/png", "image/gif", "image/webp"}


def media_kind(content_type: str) -> str:
    ct = (content_type or "").split(";")[0].strip().lower()
    if ct in PREVIEWABLE_IMAGES:
        return "image"
    for k in ("video", "audio"):
        if ct.startswith(k + "/"):
            return k
    return "document"


async def save_file(data, filename: str, content_type: str, uploaded_by: str | None = None) -> dict:
    """data: bytes or a seekable file object. Returns the public attachment dict."""
    content_type = content_type or "application/octet-stream"
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
    fid = new_id()
    result = await asyncio.to_thread(_put, f"{APP_NAME}/media/{fid}.{ext}", data, content_type)
    record = {
        "_id": fid,
        "storage_path": result["path"],
        "filename": filename,
        "content_type": content_type,
        "size": result.get("size", 0),
        "kind": media_kind(content_type),
        "uploaded_by": uploaded_by,
        "is_deleted": False,
        "created_at": now_iso(),
    }
    await db.files.insert_one(record)
    return attachment_out(record)


def attachment_out(record: dict) -> dict:
    return {
        "file_id": record["_id"],
        "filename": record["filename"],
        "content_type": record["content_type"],
        "size": record["size"],
        "kind": record["kind"],
    }


async def drop_file(file_id: str | None) -> None:
    """Hides a stored file once nothing points at it; files still shown in a chat are kept."""
    if not file_id:
        return
    for coll, field in ((db.messages, "attachment.file_id"), (db.lessons, "pdf_file.file_id"),
                        (db.banners, "image.file_id"), (db.stickers, "file_id")):
        if await coll.find_one({field: file_id}, {"_id": 1}):
            return
    await db.files.update_one({"_id": file_id}, {"$set": {"is_deleted": True}})
