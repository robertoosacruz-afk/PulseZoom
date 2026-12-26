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

from fastapi import APIRouter, BackgroundTasks, Form, HTTPException, Request
from pydantic import BaseModel, Field
from fastapi.responses import StreamingResponse
from pymongo import UpdateOne
from pymongo.errors import BulkWriteError, DuplicateKeyError

from core import CURRENT_COMPANY, DEFAULT_COMPANY, db, new_id, now_iso, raw_db
from storage import APP_NAME, _put, erase_object, open_stream

log = logging.getLogger("zapflow.backup")
router = APIRouter(prefix="/admin/backups")
cron_router = APIRouter(prefix="/api/cron")

COLLECTIONS = ["conversations", "messages", "files", "gestao_clients", "gestao_products", "gestao_sales", "gestao_receivables", "gestao_quotes", "gestao_expenses", "gestao_cash", "gestao_imports", "gestao_client_history", "gestao_media", "gestao_referral_bonus", "app_catalog"]
APK = "application/vnd.android.package-archive"
PART_BYTES = 8 * 1024 * 1024
BACKUP_HOOK = None  # set by server: WhatsApp (phone, text) when the daily backup ends


def _media_query(av: bool) -> dict:
    """Photos, PDFs and APKs always; videos and audios when the owner switched them on."""
    ct = r"^(image/|application/pdf|" + APK.replace(".", r"\.") + (r"|video/|audio/)" if av else ")")
    return {"is_deleted": {"$ne": True}, "$or": [{"content_type": {"$regex": ct}}, {"filename": {"$regex": r"\.apk$", "$options": "i"}}]}


def _kind(ct: str, name: str = "") -> str:
    ct = ct or ""
    if ct == APK or name.lower().endswith(".apk"):
        return "apks"
    return {"image/": "photos", "application/pdf": "pdfs", "video/": "videos", "audio/": "audios"}.get(
        next((k for k in ("image/", "application/pdf", "video/", "audio/") if ct.startswith(k)), ""), "apks")


async def get_settings() -> dict:
    return {"include_av": True, "drive": False, "alert_phone": "", **{k: v for k, v in (await db.settings.find_one({"_id": "backup"}) or {}).items() if k in ("include_av", "drive", "alert_phone")}}
KEEP_AUTO = 30
KEEP_STORED = 3  # backups kept in the site's file storage (its quota is shared with chat photos); Drive copies are unlimited
MAX_BACKUP_BYTES = 50 * 1024 ** 3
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
                counts.update(await _write_media(gz))
            size = tmp.tell()
            stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H%M%S")
            path = f"{APP_NAME}/backups/conversas-{stamp}-{backup_id[:6]}.jsonl.gz"
            fields = {"status": "done", "path": path, "parts": 0, "size": size, "counts": counts, "finished_at": now_iso()}
            drive = await _drive_upload(backup_id, path, tmp, size)  # Drive on: the file goes only to the Drive
            if drive and drive["status"] == "done":
                fields.update(storage="drive", drive=drive)
            else:
                fields["parts"] = await asyncio.to_thread(_upload_parts, path, tmp, size)
                if drive:
                    fields["drive"] = drive
        await db.backups.update_one({"_id": backup_id}, {"$set": fields})
        log.info("conversation backup %s done (%s): %s", backup_id, fields.get("storage", "storage"), counts)
        await prune_stored()
        old = await db.backups.find({"kind": "auto", "status": "done", "retired": {"$ne": True}}).sort("created_at", -1).skip(KEEP_AUTO).to_list(100)
        if old:  # older automatic backups leave the list (soft-retired)
            await db.backups.update_many({"_id": {"$in": [o["_id"] for o in old]}}, {"$set": {"retired": True, "retired_at": now_iso()}})
    except Exception as e:
        log.exception("conversation backup failed")
        await db.backups.update_one({"_id": backup_id}, {"$set": {"status": "failed", "error": str(e)[:300], "finished_at": now_iso()}})


UPLOAD_PART = 32 * 1024 * 1024  # big single uploads are cut by the storage gateway (SSL EOF / 500): sent in pieces


def _part_path(path: str, i: int) -> str:
    return f"{path}.part{i:04d}"


def _upload_parts(path: str, tmp, size: int) -> int:
    """Uploads the backup file in 32 MB pieces, each retried with a pause; returns how many pieces."""
    import time
    tmp.seek(0)
    n = 0
    while chunk := tmp.read(UPLOAD_PART):
        for attempt in range(5):
            try:
                _put(_part_path(path, n), chunk, "application/octet-stream")
                break
            except Exception as e:
                if attempt == 4:
                    for i in range(n):  # a half-sent backup would only waste space
                        try:
                            erase_object(_part_path(path, i))
                        except Exception:
                            pass
                    raise RuntimeError(f"Falha ao enviar a parte {n + 1} de {max(1, -(-size // UPLOAD_PART))}: {e}") from e
                log.warning("backup part %s retry %s: %s", n, attempt + 1, e)
                time.sleep(5 * (attempt + 1))
        n += 1
    return n


class _Parts:
    """Reads a backup saved in pieces as one stream (same surface as open_stream's response)."""

    def __init__(self, doc: dict):
        self.doc = doc

    def iter_content(self, chunk_size: int = 1024 * 1024):
        if self.doc.get("storage") == "drive":
            import gdrive
            yield from gdrive.download_sync(self.doc["drive"]["file_id"], chunk_size)
            return
        if not self.doc.get("parts"):  # older backups: one object
            yield from open_stream(self.doc["path"]).iter_content(chunk_size)
            return
        for i in range(self.doc["parts"]):
            yield from open_stream(_part_path(self.doc["path"], i)).iter_content(chunk_size)


def open_backup(doc: dict) -> _Parts:
    return _Parts(doc)


def _erase_backup(doc: dict) -> None:
    for p in ([_part_path(doc["path"], i) for i in range(doc["parts"])] if doc.get("parts") else [doc["path"]]):
        erase_object(p)


_pruning = False


async def prune_stored() -> None:
    """Keeps only the newest KEEP_STORED backups in the file storage; older ones are emptied (Drive copies stay)."""
    global _pruning
    if _pruning:
        return
    _pruning = True
    try:
        q = {"path": {"$type": "string"}, "storage": {"$ne": "drive"}, "erased": {"$ne": True}}
        done = await db.backups.find({**q, "status": "done", "retired": {"$ne": True}}, {"_id": 1}).sort("created_at", -1).to_list(KEEP_STORED)
        old = await db.backups.find({**q, "_id": {"$nin": [d["_id"] for d in done]}}).to_list(500)
        for d in old:
            try:
                await asyncio.to_thread(_erase_backup, d)
            except Exception as e:
                log.warning("could not empty old backup %s: %s", d["_id"], e)
                break
            gone = d.get("storage") != "drive" and (d.get("drive") or {}).get("status") != "done"
            await db.backups.update_one({"_id": d["_id"]}, {"$set": {"erased": True, "erased_at": now_iso(), **({"retired": True} if gone else {"storage": "drive"})}})
    finally:
        _pruning = False


async def _drive_upload(backup_id: str, path: str, tmp, size: int) -> dict | None:
    import gdrive
    if not ((await get_settings())["drive"] and drive_available()):
        return None

    def chunks():
        tmp.seek(0)
        while c := tmp.read(1024 * 1024):
            yield c
    try:
        return {"status": "done", "file_id": await gdrive.upload(path.rsplit("/", 1)[-1], size, chunks()), "at": now_iso()}
    except Exception as e:
        log.warning("backup %s to drive failed: %s", backup_id, e)
        return {"status": "failed", "error": str(e)[:200], "at": now_iso()}


async def _reap_stuck() -> None:
    """Backups cut by a server restart stay 'running' forever: shown as failed after the timeout."""
    since = (datetime.now(timezone.utc) - RUNNING_TIMEOUT).isoformat()
    await db.backups.update_many({"status": "running", "created_at": {"$lte": since}},
                                 {"$set": {"status": "failed", "error": "Interrompido (o servidor reiniciou durante o backup)", "finished_at": now_iso()}})


async def _write_media(gz) -> dict:
    """Each file goes inside the backup in 8 MB parts, so a restore brings it back even if the storage was lost."""
    av = (await get_settings())["include_av"]
    counts = {"photos": 0, "pdfs": 0, "apks": 0, "videos": 0, "audios": 0}
    async for f in db.files.find(_media_query(av), {"storage_path": 1, "content_type": 1, "filename": 1}):
        def dump(f=f) -> int:
            n, buf = 0, b""
            def flush(data: bytes) -> None:
                nonlocal n
                gz.write((json.dumps({"blob": f["storage_path"], "ct": f["content_type"], "part": n, "b64": base64.b64encode(data).decode()}) + "\n").encode())
                n += 1
            for chunk in open_stream(f["storage_path"]).iter_content(1024 * 1024):
                buf += chunk
                if len(buf) >= PART_BYTES:
                    flush(buf)
                    buf = b""
            if buf:
                flush(buf)
            return n
        try:
            if await asyncio.to_thread(dump):
                counts[_kind(f["content_type"], f.get("filename") or "")] += 1
        except Exception:
            log.warning("backup: file %s unreadable", f["_id"])
    return counts


def drive_available() -> bool:
    import gdrive
    from local_auth import local_mode
    return bool(gdrive.connection_id()) and not local_mode() and (CURRENT_COMPANY.get() or DEFAULT_COMPANY) == DEFAULT_COMPANY


def _summary(b: dict) -> str:
    if b.get("status") != "done":
        return f"❌ Falhou: {b.get('error') or 'erro desconhecido'}"
    c = b.get("counts") or {}
    mb = (b.get("size") or 0) / 1048576
    line = (f"✅ {c.get('gestao_clients', 0)} clientes · {c.get('conversations', 0)} conversas · {c.get('photos', 0)} fotos · {c.get('pdfs', 0)} PDFs · "
            f"{c.get('apks', 0)} APKs" + (f" · {c.get('videos', 0)} vídeos · {c.get('audios', 0)} áudios" if c.get("videos") or c.get("audios") else "") + f" · {mb:.1f} MB")
    d = b.get("drive") or {}
    return line + ({"done": "\n☁️ Cópia salva no Google Drive", "failed": f"\n⚠️ Google Drive: {d.get('error')}"}.get(d.get("status"), ""))


async def backup_all_companies() -> None:
    """Daily: one separate backup for Empresa 1 and for each subscriber in trial or active, one after the other."""
    ids = [DEFAULT_COMPANY] + [c["_id"] for c in await db.companies.find({"status": {"$in": ["trial", "active"]}}, {"_id": 1}).to_list(5000)]
    for cid in dict.fromkeys(ids):
        token = CURRENT_COMPANY.set(cid)
        try:
            doc = await _new_backup("auto")
            if doc:
                await run_backup(doc["_id"])
                phone = (await get_settings())["alert_phone"]
                if phone and BACKUP_HOOK:
                    await BACKUP_HOOK(phone, "💾 *Backup diário*\n" + _summary(await db.backups.find_one({"_id": doc["_id"]})))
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
    await _reap_stuck()
    since = (datetime.now(timezone.utc) - RUNNING_TIMEOUT).isoformat()
    if await db.backups.find_one({"status": "running", "created_at": {"$gt": since}}):
        return None
    doc = {"_id": new_id(), "kind": kind, "status": "running", "created_at": now_iso()}
    await db.backups.insert_one(doc)
    return doc


def _lines(fh):
    head = fh.read(2)
    fh.seek(0)
    src = gzip.GzipFile(fileobj=fh, mode="rb") if head == b"\x1f\x8b" else fh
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
    added.update({k: 0 for k in ("photos", "pdfs", "apks", "videos", "audios")})
    cur, tmp = None, None

    async def flush():
        tmp.seek(0)
        await asyncio.to_thread(_put, cur["blob"], tmp, cur.get("ct") or "application/octet-stream")
        tmp.close()
        added[_kind(cur.get("ct") or "", cur["blob"])] += 1

    while blob:
        if blob["blob"] in new_paths:
            if cur and cur["blob"] != blob["blob"]:
                await flush()
                cur = None
            if not cur:
                cur, tmp = blob, tempfile.TemporaryFile()
            tmp.write(base64.b64decode(blob["b64"]))
        blob = await asyncio.to_thread(next, rows, None)
    if cur:
        await flush()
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
    await _reap_stuck()
    asyncio.create_task(prune_stored())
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
    resp = open_backup(doc)
    name = doc["path"].rsplit("/", 1)[-1]
    return StreamingResponse(resp.iter_content(chunk_size=1024 * 256), media_type="application/gzip",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


async def _run_restore(rid: str, job) -> None:
    try:
        added = await job()
        await db.backup_restores.update_one({"_id": rid}, {"$set": {"status": "done", "added": added, "finished_at": now_iso()}})
    except HTTPException as e:
        await db.backup_restores.update_one({"_id": rid}, {"$set": {"status": "failed", "error": e.detail, "finished_at": now_iso()}})
    except Exception as e:
        log.exception("restore failed")
        await db.backup_restores.update_one({"_id": rid}, {"$set": {"status": "failed", "error": str(e)[:300], "finished_at": now_iso()}})


async def _start_restore(job) -> dict:
    """Big backups take minutes: the restore runs in the background and the screen follows its status."""
    rid = new_id()
    await db.backup_restores.insert_one({"_id": rid, "status": "running", "created_at": now_iso()})
    asyncio.create_task(_run_restore(rid, job))
    return {"restore_id": rid}


@router.post("/{backup_id}/restore")
async def restore_saved(backup_id: str):
    doc = await db.backups.find_one({"_id": backup_id, "status": "done"})
    if not doc:
        raise HTTPException(404, "Backup não encontrado")
    return await _start_restore(lambda: _restore_stream(open_backup(doc)))


@router.post("/restore-upload")
async def restore_upload(upload_id: str = Form(...)):
    """The backup file was sent before in 1 MB pieces (up to 50 GB)."""
    from uploads import finish_upload, take_upload
    up = await db.uploads.find_one({"_id": upload_id, "purpose": "backup"}, {"user_id": 1})
    if not up:
        raise HTTPException(404, "Envio não encontrado ou expirado")
    async def job():  # rebuilding a multi-GB file takes a while: done in the background too
        fh, _name, _ct = await take_upload(upload_id, up["user_id"])
        try:
            return await restore_file(fh)
        finally:
            fh.close()
            await finish_upload(upload_id)
    return await _start_restore(job)


@router.get("/restores/{rid}")
async def restore_status(rid: str):
    doc = await db.backup_restores.find_one({"_id": rid})
    if not doc:
        raise HTTPException(404, "Restauração não encontrada")
    return {k: v for k, v in doc.items() if k != "_id"}


class BackupSettings(BaseModel):
    include_av: bool = False
    drive: bool = False
    alert_phone: str = Field("", max_length=30)


@router.get("/settings")
async def backup_settings():
    return {**await get_settings(), "drive_available": drive_available()}


@router.put("/settings")
async def save_backup_settings(body: BackupSettings):
    data = {**body.model_dump(), "alert_phone": "".join(ch for ch in body.alert_phone if ch.isdigit())}
    await db.settings.update_one({"_id": "backup"}, {"$set": data}, upsert=True)
    return {**data, "drive_available": drive_available()}


class DriveStoreIn(BaseModel):
    on: bool
    folder_name: str = Field("", max_length=100)


def _drive_store_out(doc: dict) -> dict:
    import drive_store
    fid = doc.get("folder_id") or ""
    return {"available": drive_available(), "on": bool(doc.get("on")), "folder_name": doc.get("folder_name") or drive_store.DEFAULT_FOLDER,
            "folder_url": f"https://drive.google.com/drive/folders/{fid}" if fid else ""}


@router.get("/drive-store")
async def get_drive_store():
    """Platform owner: chat photos/audios/files saved in a Google Drive folder."""
    doc = await raw_db.settings.find_one({"_id": "drive_store"}) or {}
    return {**_drive_store_out(doc), "files": await raw_db.drive_objects.count_documents({"file_id": {"$type": "string"}})}


@router.put("/drive-store")
async def save_drive_store(body: DriveStoreIn):
    import drive_store
    import gdrive
    if not drive_available():
        raise HTTPException(403, "O Google Drive não está disponível nesta conta")
    name = body.folder_name.strip() or drive_store.DEFAULT_FOLDER
    doc = await raw_db.settings.find_one({"_id": "drive_store"}) or {}
    fid = doc.get("folder_id")
    try:
        if fid and name != doc.get("folder_name"):  # same folder, new name
            r = await gdrive._call("PATCH", f"https://www.googleapis.com/drive/v3/files/{fid}", json={"name": name})
            if r.is_error:
                fid = None
        if not fid and body.on:
            r = await gdrive._call("POST", "https://www.googleapis.com/drive/v3/files", params={"fields": "id"},
                                   json={"name": name, "mimeType": "application/vnd.google-apps.folder"})
            if r.is_error:
                raise HTTPException(502, f"Não consegui criar a pasta no Drive ({r.status_code})")
            fid = r.json()["id"]
    except gdrive.DriveError as e:
        raise HTTPException(502, str(e))
    await raw_db.settings.update_one({"_id": "drive_store"}, {"$set": {"on": body.on, "folder_name": name, "folder_id": fid, "updated_at": now_iso()}}, upsert=True)
    drive_store.reset_cache()
    return await get_drive_store()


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
