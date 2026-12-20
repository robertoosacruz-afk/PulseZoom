"""Conversation backups: gzip JSON-lines snapshots in object storage (manual + daily cron), restorable without overwriting."""
import asyncio
import base64
import gzip
import hmac
import json
import logging
import os
import tempfile
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from pymongo import UpdateOne
from pymongo.errors import BulkWriteError, DuplicateKeyError

from core import CURRENT_COMPANY, DEFAULT_COMPANY, db, new_id, now_iso, raw_db
from storage import APP_NAME, _put, open_stream

log = logging.getLogger("zapflow.backup")
router = APIRouter(prefix="/admin/backups")
cron_router = APIRouter(prefix="/api/cron")

COLLECTIONS = ["conversations", "messages", "files", "gestao_clients", "gestao_products", "gestao_sales", "gestao_receivables", "gestao_quotes", "gestao_expenses", "gestao_cash", "gestao_imports", "gestao_client_history", "gestao_media", "gestao_referral_bonus", "app_catalog"]
MEDIA_TYPES = {"$regex": r"^(image/|application/pdf)"}
KEEP_AUTO = 30
MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
RUNNING_TIMEOUT = timedelta(minutes=30)


def backup_out(d: dict) -> dict:
    out = {k: v for k, v in d.items() if k not in ("_id", "path")}
    out["id"] = d["_id"]
    return out


async def run_backup(backup_id: str) -> None:
    try:
        counts: dict[str, int] = {}
        with tempfile.TemporaryFile() as tmp:  # streamed to a compressed temp file so big collections don't fill memory
            with gzip.GzipFile(fileobj=tmp, mode="wb") as gz:
                gz.write((json.dumps({"type": "header", "app": "pulsezoom", "version": 1, "created_at": now_iso()}) + "\n").encode())
                for c in COLLECTIONS:
                    counts[c] = 0
                    async for d in db[c].find({}):
                        gz.write((json.dumps({"c": c, "d": d}, default=str, ensure_ascii=False) + "\n").encode())
                        counts[c] += 1
                counts["photos"], counts["pdfs"] = await _write_media(gz)
            size = tmp.tell()
            stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H%M%S")
            path = f"{APP_NAME}/backups/conversas-{stamp}-{backup_id[:6]}.jsonl.gz"
            await asyncio.to_thread(_put, path, tmp, "application/gzip")
        await db.backups.update_one({"_id": backup_id}, {"$set": {
            "status": "done", "path": path, "size": size, "counts": counts, "finished_at": now_iso()}})
        log.info("conversation backup %s done: %s", backup_id, counts)
        old = await db.backups.find({"kind": "auto", "status": "done", "retired": {"$ne": True}}).sort("created_at", -1).skip(KEEP_AUTO).to_list(100)
        if old:  # older automatic backups leave the list (soft-retired)
            await db.backups.update_many({"_id": {"$in": [o["_id"] for o in old]}}, {"$set": {"retired": True, "retired_at": now_iso()}})
    except Exception as e:
        log.exception("conversation backup failed")
        await db.backups.update_one({"_id": backup_id}, {"$set": {"status": "failed", "error": str(e)[:300], "finished_at": now_iso()}})


async def _write_media(gz) -> tuple[int, int]:
    """Photos and PDFs go inside the backup with their content, so a restore brings them back even if the storage was lost."""
    photos = pdfs = 0
    async for f in db.files.find({"is_deleted": {"$ne": True}, "content_type": MEDIA_TYPES}, {"storage_path": 1, "content_type": 1}):
        try:
            raw = await asyncio.to_thread(lambda p=f["storage_path"]: open_stream(p).content)
        except Exception:
            log.warning("backup: file %s unreadable", f["_id"])
            continue
        if not raw:
            continue
        gz.write((json.dumps({"blob": f["storage_path"], "ct": f["content_type"], "b64": base64.b64encode(raw).decode()}) + "\n").encode())
        if f["content_type"].startswith("image/"):
            photos += 1
        else:
            pdfs += 1
    return photos, pdfs


async def backup_all_companies() -> None:
    """Daily: one separate backup for Empresa 1 and for each subscriber in trial or active, one after the other."""
    ids = [DEFAULT_COMPANY] + [c["_id"] for c in await db.companies.find({"status": {"$in": ["trial", "active"]}}, {"_id": 1}).to_list(5000)]
    for cid in dict.fromkeys(ids):
        token = CURRENT_COMPANY.set(cid)
        try:
            doc = await _new_backup("auto")
            if doc:
                await run_backup(doc["_id"])
        except Exception:
            log.exception("daily backup %s", cid)
        finally:
            CURRENT_COMPANY.reset(token)


async def start_backup(kind: str) -> dict | None:
    doc = await _new_backup(kind)
    if doc:
        asyncio.create_task(run_backup(doc["_id"]))
    return doc


async def _new_backup(kind: str) -> dict | None:
    since = (datetime.now(timezone.utc) - RUNNING_TIMEOUT).isoformat()
    if await db.backups.find_one({"status": "running", "created_at": {"$gt": since}}):
        return None
    doc = {"_id": new_id(), "kind": kind, "status": "running", "created_at": now_iso()}
    await db.backups.insert_one(doc)
    return doc


def _lines(fh):
    head = fh.read(2)
    fh.seek(0)
    src = gzip.GzipFile(fileobj=fh) if head == b"\x1f\x8b" else fh
    for line in src:
        if line.strip():
            yield json.loads(line)


async def restore_file(fh) -> dict:
    """Reads the backup from a file: records first, then the photos/PDFs of files that were missing."""
    try:
        rows = _lines(fh)
        header = next(rows)
    except Exception:
        raise HTTPException(422, "Arquivo de backup inválido")
    if header.get("type") != "header" or header.get("app") != "pulsezoom":
        raise HTTPException(422, "Este arquivo não é um backup do Pulse Zoom")
    docs: dict = {c: [] for c in COLLECTIONS}
    blob = None
    try:
        for row in rows:
            if "blob" in row:
                blob = row
                break
            if row.get("c") in docs and isinstance(row.get("d"), dict) and "_id" in row["d"]:
                docs[row["c"]].append(row["d"])
    except Exception:
        raise HTTPException(422, "Arquivo de backup inválido")
    added, new_paths = await restore(docs)
    added["photos"] = added["pdfs"] = 0
    while blob:
        if blob["blob"] in new_paths:
            await asyncio.to_thread(_put, blob["blob"], base64.b64decode(blob["b64"]), blob.get("ct") or "application/octet-stream")
            added["photos" if (blob.get("ct") or "").startswith("image/") else "pdfs"] += 1
        blob = next(rows, None)
    return added


async def restore(docs_by_col: dict) -> tuple[dict, set]:
    """Adds what is missing; never overwrites or deletes existing records."""
    added, new_paths = {}, set()
    mine = CURRENT_COMPANY.get() or DEFAULT_COMPANY
    for col, docs in docs_by_col.items():
        docs = [d for d in docs if d.get("company_id") in (None, mine)]  # another company's records are never brought in
        if col == "files" and docs:  # a file record may only point at storage no other company uses
            taken = {f["storage_path"] async for f in raw_db.files.find(
                {"storage_path": {"$in": [d.get("storage_path") for d in docs]}, "company_id": {"$nin": [mine] + ([None] if mine == DEFAULT_COMPANY else [])}},
                {"storage_path": 1})}
            docs = [d for d in docs if isinstance(d.get("storage_path"), str) and d["storage_path"] not in taken]
        n = 0
        for i in range(0, len(docs), 1000):
            chunk = docs[i:i + 1000]
            ops = [UpdateOne({"_id": d["_id"]}, {"$setOnInsert": {k: v for k, v in d.items() if k != "_id"}}, upsert=True) for d in chunk]
            try:
                ups = (await db[col].bulk_write(ops, ordered=False)).upserted_ids
            except BulkWriteError as e:  # e.g. a unique field already taken: skip that record, keep the rest
                ups = {u["index"]: u["_id"] for u in e.details.get("upserted", [])}
            n += len(ups)
            if col == "files":
                new_paths |= {chunk[idx]["storage_path"] for idx in ups}
        added[col] = n
    return added, new_paths


async def _restore_stream(resp) -> dict:
    with tempfile.TemporaryFile() as tmp:
        await asyncio.to_thread(lambda: [tmp.write(c) for c in resp.iter_content(1024 * 1024)])
        tmp.seek(0)
        return await restore_file(tmp)


@router.get("")
async def list_backups():
    docs = await db.backups.find({"retired": {"$ne": True}}).sort("created_at", -1).to_list(100)
    return [backup_out(d) for d in docs]


@router.post("")
async def create_backup():
    doc = await start_backup("manual")
    if not doc:
        raise HTTPException(409, "Já existe um backup em andamento")
    return backup_out(doc)


@router.get("/{backup_id}/download")
async def download_backup(backup_id: str):
    doc = await db.backups.find_one({"_id": backup_id, "status": "done"})
    if not doc:
        raise HTTPException(404, "Backup não encontrado")
    resp = await asyncio.to_thread(open_stream, doc["path"])
    name = doc["path"].rsplit("/", 1)[-1]
    return StreamingResponse(resp.iter_content(chunk_size=1024 * 256), media_type="application/gzip",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.post("/{backup_id}/restore")
async def restore_saved(backup_id: str):
    doc = await db.backups.find_one({"_id": backup_id, "status": "done"})
    if not doc:
        raise HTTPException(404, "Backup não encontrado")
    resp = await asyncio.to_thread(open_stream, doc["path"])
    return {"added": await _restore_stream(resp)}


@router.post("/restore-upload")
async def restore_upload(file: UploadFile = File(...)):
    file.file.seek(0, 2)
    if file.file.tell() > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Arquivo maior que 2 GB")
    file.file.seek(0)
    return {"added": await restore_file(file.file)}


@cron_router.post("/daily-backup")
async def cron_daily_backup(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    if not secret or not token or not hmac.compare_digest(token, secret):
        raise HTTPException(401, "unauthorized")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "invalid body")
    run_id = request.headers.get("x-webhook-id") or (body or {}).get("run_id") or new_id()
    try:
        await db.cron_runs.insert_one({"_id": f"daily-backup:{run_id}", "at": now_iso()})
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True}
    background.add_task(backup_all_companies)
    return {"ok": True}
