"""Chat files (photos, audios, documents, WhatsApp session) kept in a Google Drive folder instead of the site's file storage.
Sync code: storage._put / open_stream run in worker threads."""
import logging
import os
import threading
import time

import requests
from pymongo import MongoClient

log = logging.getLogger("zapflow.drive_store")
BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
DEFAULT_FOLDER = "Pulse Zoom - Arquivos"
_lock = threading.Lock()
_token = ("", 0.0)
_cfg = ({}, 0.0)
_db = None


def _mongo():
    global _db
    if _db is None:
        _db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    return _db


def available() -> bool:
    return bool(os.environ.get("GOOGLEDRIVE_CONNECTION_ID", "").strip())


def config() -> dict:
    """{"on": bool, "folder_name": str, "folder_id": str}; cached 30 s so every replica follows a change quickly."""
    global _cfg
    if time.time() - _cfg[1] > 30:
        doc = _mongo().settings.find_one({"_id": "drive_store"}) or {}
        _cfg = ({"on": bool(doc.get("on")), "folder_name": doc.get("folder_name") or DEFAULT_FOLDER, "folder_id": doc.get("folder_id") or ""}, time.time())
    return _cfg[0]


def reset_cache() -> None:
    global _cfg
    _cfg = ({}, 0.0)


def enabled() -> bool:
    return available() and config()["on"]


def _access() -> str:
    global _token
    with _lock:
        if _token[0] and time.time() < _token[1] - 60:
            return _token[0]
        r = requests.post(BASE.rstrip("/") + "/connectors/v2/access-token", timeout=15,
                          headers={"Authorization": f"Bearer {os.environ['EMERGENT_LLM_KEY']}"},
                          json={"connection_id": os.environ.get("GOOGLEDRIVE_CONNECTION_ID", "").strip()})
        if r.status_code != 200:
            raise RuntimeError("Google Drive desconectado: reconecte o Drive")
        _token = (r.json()["access_token"], time.time() + 1800)
        return _token[0]


def _req(method: str, url: str, **kw) -> requests.Response:
    global _token
    for _ in range(2):
        r = requests.request(method, url, headers={**kw.pop("headers", {}), "Authorization": f"Bearer {_access()}"}, **kw)
        if r.status_code != 401:
            return r
        _token = ("", 0.0)
    return r


def folder_id() -> str:
    cfg = config()
    if cfg["folder_id"]:
        r = _req("GET", f"https://www.googleapis.com/drive/v3/files/{cfg['folder_id']}", params={"fields": "id,trashed"}, timeout=20)
        if r.status_code == 200 and not r.json().get("trashed"):
            return cfg["folder_id"]
    r = _req("POST", "https://www.googleapis.com/drive/v3/files", params={"fields": "id"}, timeout=20,
             json={"name": cfg["folder_name"], "mimeType": "application/vnd.google-apps.folder"})
    r.raise_for_status()
    fid = r.json()["id"]
    _mongo().settings.update_one({"_id": "drive_store"}, {"$set": {"folder_id": fid}}, upsert=True)
    reset_cache()
    return fid


def put(path: str, data, content_type: str) -> dict:
    """Resumable upload (any size) into the folder; path -> Drive id kept in drive_objects."""
    size = len(data) if isinstance(data, (bytes, bytearray)) else os.fstat(data.fileno()).st_size
    if hasattr(data, "seek"):
        data.seek(0)
    r = _req("POST", "https://www.googleapis.com/upload/drive/v3/files", params={"uploadType": "resumable", "fields": "id"}, timeout=30,
             headers={"X-Upload-Content-Type": content_type, "X-Upload-Content-Length": str(size)},
             json={"name": path.rsplit("/", 1)[-1], "parents": [folder_id()], "appProperties": {"pz_path": path[:120]}})
    if not r.ok or not r.headers.get("location"):
        raise RuntimeError(f"O Google Drive recusou o arquivo ({r.status_code})")
    up = requests.put(r.headers["location"], data=data if size else b"", timeout=1800, headers={"Content-Length": str(size)})
    up.raise_for_status()
    fid = up.json()["id"]
    old = _mongo().drive_objects.find_one_and_update({"_id": path}, {"$set": {"file_id": fid, "size": size, "at": time.time()}}, upsert=True)
    if old and old.get("file_id") and old["file_id"] != fid:  # replaced (e.g. WhatsApp session): the old copy goes away
        _req("DELETE", f"https://www.googleapis.com/drive/v3/files/{old['file_id']}", timeout=20)
    return {"path": path, "size": size}


def file_id(path: str) -> str | None:
    doc = _mongo().drive_objects.find_one({"_id": path}, {"file_id": 1})
    return doc and doc.get("file_id")


def open_stream(fid: str) -> requests.Response:
    r = _req("GET", f"https://www.googleapis.com/drive/v3/files/{fid}", params={"alt": "media"}, stream=True, timeout=120)
    r.raise_for_status()
    return r


def delete(path: str) -> None:
    doc = _mongo().drive_objects.find_one_and_update({"_id": path, "file_id": {"$ne": None}}, {"$set": {"file_id": None, "deleted_at": time.time()}})
    if doc and doc.get("file_id"):
        _req("DELETE", f"https://www.googleapis.com/drive/v3/files/{doc['file_id']}", timeout=20)
