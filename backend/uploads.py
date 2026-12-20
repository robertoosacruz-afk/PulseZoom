"""Chunked uploads: big files go up in small pieces, each its own short request with a fresh login token."""
import os
import tempfile
import uuid
from datetime import datetime, timedelta, timezone

from bson import Binary
from fastapi import HTTPException
from pydantic import BaseModel, Field

from core import db
from storage import MAX_FILE_BYTES

CHUNK_BYTES = 1024 * 1024
UPLOAD_TTL = timedelta(hours=6)


class UploadInit(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(default="application/octet-stream", max_length=150)
    size: int = Field(gt=0)
    purpose: str = Field("", max_length=20)


BACKUP_MAX = 50 * 1024 ** 3


async def start_upload(body: UploadInit, user_id: str, is_admin: bool = False) -> dict:
    backup = body.purpose == "backup" and is_admin  # only admins send backup files, up to 50 GB
    if body.size > (BACKUP_MAX if backup else MAX_FILE_BYTES):
        raise HTTPException(413, "Arquivo maior que 50 GB" if backup else "Arquivo maior que 2 GB (limite do WhatsApp)")
    upload_id = uuid.uuid4().hex
    await db.uploads.insert_one({"_id": upload_id, "user_id": user_id, "filename": body.filename,
                                 "content_type": body.content_type or "application/octet-stream", "size": body.size,
                                 "chunks": -(-body.size // CHUNK_BYTES), "purpose": "backup" if backup else "", "created_at": datetime.now(timezone.utc)})
    return {"upload_id": upload_id, "chunk_size": CHUNK_BYTES}


async def chunk_target(upload_id: str, index: int) -> int:
    """Expected byte size of a chunk. The random upload_id, issued to a signed-in user, is the credential for its chunks,
    so slow links never fail on a login token that expired mid-transfer."""
    up = await db.uploads.find_one({"_id": upload_id, "status": {"$ne": "claimed"},
                                    "created_at": {"$gt": datetime.now(timezone.utc) - UPLOAD_TTL}})
    if not up:
        raise HTTPException(404, "Envio não encontrado ou expirado")
    if not 0 <= index < up["chunks"]:
        raise HTTPException(400, "Parte inválida")
    return min(CHUNK_BYTES, up["size"] - index * CHUNK_BYTES)


async def put_chunk(upload_id: str, index: int, data: bytes, expected: int) -> dict:
    if len(data) != expected:
        raise HTTPException(400, "Tamanho da parte não confere")
    await db.upload_chunks.replace_one({"_id": f"{upload_id}:{index}"}, {
        "_id": f"{upload_id}:{index}", "upload_id": upload_id, "index": index, "data": Binary(data),
        "created_at": datetime.now(timezone.utc)}, upsert=True)
    return {"ok": True}


async def take_upload(upload_id: str, user_id: str):
    """Reassembles a finished chunked upload into a temp file; returns (file, filename, content_type).
    Call finish_upload once the file is stored, or release_upload if storing failed."""
    up = await db.uploads.find_one({"_id": upload_id, "user_id": user_id, "status": {"$ne": "claimed"},
                                    "created_at": {"$gt": datetime.now(timezone.utc) - UPLOAD_TTL}})
    if not up:
        raise HTTPException(404, "Envio não encontrado ou expirado")
    if await db.upload_chunks.count_documents({"upload_id": upload_id}) != up["chunks"]:
        raise HTTPException(400, "O envio do arquivo não terminou")
    if not await db.uploads.find_one_and_update({"_id": upload_id, "status": {"$ne": "claimed"}}, {"$set": {"status": "claimed"}}):
        raise HTTPException(404, "Envio não encontrado ou expirado")
    tmp = tempfile.SpooledTemporaryFile(max_size=32 * 1024 * 1024, dir=os.environ.get("STORAGE_DIR") or None)
    async for chunk in db.upload_chunks.find({"upload_id": upload_id}).sort("index", 1):
        tmp.write(chunk["data"])
    tmp.seek(0)
    return tmp, up["filename"], up["content_type"]


async def finish_upload(upload_id: str) -> None:
    await db.upload_chunks.delete_many({"upload_id": upload_id})
    await db.uploads.delete_one({"_id": upload_id})


async def release_upload(upload_id: str) -> None:
    await db.uploads.update_one({"_id": upload_id}, {"$unset": {"status": ""}})
