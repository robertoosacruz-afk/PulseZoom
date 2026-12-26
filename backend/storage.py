import asyncio
import os

import logging

import requests

from core import db, new_id, now_iso

STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "zapflow"
log = logging.getLogger("zapflow.storage")
MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024  # WhatsApp's own limit for documents

_storage_key = None
LOCAL_DIR = os.environ.get("STORAGE_DIR", "").strip()  # self-hosted: files live on this disk folder


class _LocalStream:
    """Same surface as the requests.Response the callers use (iter_content, content, close)."""

    def __init__(self, path: str):
        self._fh = open(path, "rb")

    def iter_content(self, chunk_size: int = 256 * 1024):
        try:
            while chunk := self._fh.read(chunk_size):
                yield chunk
        finally:
            self._fh.close()

    @property
    def content(self) -> bytes:
        with self._fh:
            return self._fh.read()

    def close(self) -> None:
        self._fh.close()


def _local_path(path: str) -> str:
    full = os.path.realpath(os.path.join(LOCAL_DIR, path))
    if not full.startswith(os.path.realpath(LOCAL_DIR) + os.sep):
        raise ValueError("invalid storage path")
    return full


def _put_local(path: str, data) -> dict:
    full = _local_path(path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    tmp = full + ".part"
    with open(tmp, "wb") as fh:
        if isinstance(data, (bytes, bytearray)):
            fh.write(data)
        else:
            data.seek(0)
            while chunk := data.read(1024 * 1024):
                fh.write(chunk)
    os.replace(tmp, full)
    return {"path": path, "size": os.path.getsize(full)}


def init_storage(force: bool = False) -> str:
    global _storage_key
    if LOCAL_DIR:
        os.makedirs(LOCAL_DIR, exist_ok=True)
        return "local"
    if _storage_key and not force:
        return _storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": os.environ.get("EMERGENT_LLM_KEY")}, timeout=30)
    resp.raise_for_status()
    _storage_key = resp.json()["storage_key"]
    return _storage_key


def _put(path: str, data, content_type: str) -> dict:
    if LOCAL_DIR:
        return _put_local(path, data)
    import drive_store
    if drive_store.enabled():
        return drive_store.put(path, data, content_type)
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
    if resp.status_code in (402, 439) and drive_store.available():  # site storage full / no balance: the Drive folder takes it
        log.warning("file storage refused %s (%s): saved in Google Drive", path, resp.status_code)
        return drive_store.put(path, data, content_type)
    resp.raise_for_status()
    return resp.json()


def erase_object(path: str) -> None:
    """Removes a stored file's content: deleted on a local disk; in the cloud bucket (no delete API) overwritten with nothing."""
    if LOCAL_DIR:
        try:
            os.remove(_local_path(path))
        except FileNotFoundError:
            pass
        return
    import drive_store
    if drive_store.available() and drive_store.file_id(path):
        drive_store.delete(path)
        return
    _put(path, b"", "application/octet-stream")


def open_stream(path: str) -> requests.Response:
    if LOCAL_DIR:
        return _LocalStream(_local_path(path))
    import drive_store
    fid = drive_store.available() and drive_store.file_id(path)
    if fid:
        return drive_store.open_stream(fid)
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
    if await db.gestao_media.find_one({"file_id": file_id, "hidden": {"$ne": True}}, {"_id": 1}):
        return  # kept in the Gestão media gallery
    if await db.settings.find_one({"_id": "gestao", "$or": [{f"reminders.{k}.media.file_id": file_id} for k in ("before", "today", "overdue")]}, {"_id": 1}):
        return  # still the photo/video of a Gestão reminder
    await db.files.update_one({"_id": file_id}, {"$set": {"is_deleted": True}})
