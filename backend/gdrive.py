"""Copy of the daily backup in the platform owner's Google Drive (Emergent connector token, resumable upload)."""
import asyncio
import os
import time
from datetime import datetime

import httpx

from core import raw_db

CONNECTORS_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
FOLDER_NAME = "Pulse Zoom - Backups"
PART = 32 * 1024 * 1024  # multiple of 256 KB, as Drive asks
_token: tuple[str, float] = ("", 0.0)


class DriveError(Exception):
    pass


def connection_id() -> str:
    return os.environ.get("GOOGLEDRIVE_CONNECTION_ID", "").strip()


async def _access(fresh: bool = False) -> str:
    global _token
    if _token[0] and not fresh and time.time() < _token[1] - 60:
        return _token[0]
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(CONNECTORS_BASE.rstrip("/") + "/connectors/v2/access-token",
                         headers={"Authorization": f"Bearer {os.environ['EMERGENT_LLM_KEY']}"}, json={"connection_id": connection_id()})
    body = r.json()
    if r.status_code != 200:
        raise DriveError({"connection_expired": "Reconecte o Google Drive no chat", "connection_not_found": "Conecte o Google Drive no chat"}
                         .get(body.get("code"), body.get("message") or "Google Drive indisponível"))
    try:
        exp = datetime.fromisoformat(body["expires_at"].replace("Z", "+00:00")).timestamp()
    except (AttributeError, KeyError, ValueError):
        exp = time.time() + 300
    _token = (body["access_token"], exp)
    return _token[0]


async def _call(method: str, url: str, **kw) -> httpx.Response:
    for fresh in (False, True):
        headers = {**kw.pop("headers", {}), "Authorization": f"Bearer {await _access(fresh)}"}
        async with httpx.AsyncClient(timeout=300) as c:
            r = await c.request(method, url, headers=headers, **kw)
        if r.status_code != 401:
            return r
        kw["headers"] = {k: v for k, v in headers.items() if k != "Authorization"}
    return r


async def _folder() -> str:
    doc = await raw_db.settings.find_one({"_id": "gdrive"}) or {}
    if doc.get("folder_id"):
        r = await _call("GET", f"https://www.googleapis.com/drive/v3/files/{doc['folder_id']}", params={"fields": "id,trashed"})
        if r.status_code == 200 and not r.json().get("trashed"):
            return doc["folder_id"]
    r = await _call("POST", "https://www.googleapis.com/drive/v3/files", params={"fields": "id"},
                    json={"name": FOLDER_NAME, "mimeType": "application/vnd.google-apps.folder"})
    if r.is_error:
        raise DriveError(f"Não consegui criar a pasta no Drive ({r.status_code})")
    await raw_db.settings.update_one({"_id": "gdrive"}, {"$set": {"folder_id": r.json()["id"]}}, upsert=True)
    return r.json()["id"]


async def upload(name: str, size: int, chunks) -> str:
    """chunks: sync iterator of bytes (the stored backup). Returns the Drive file id."""
    folder = await _folder()
    r = await _call("POST", "https://www.googleapis.com/upload/drive/v3/files", params={"uploadType": "resumable"},
                    headers={"X-Upload-Content-Type": "application/gzip", "X-Upload-Content-Length": str(size)},
                    json={"name": name, "parents": [folder]})
    if r.is_error or not r.headers.get("location"):
        raise DriveError(f"O Google Drive recusou o envio ({r.status_code})")
    url, sent, buf = r.headers["location"], 0, b""
    it = iter(chunks)
    while True:
        nxt = await asyncio.to_thread(next, it, None)
        if nxt is not None:
            buf += nxt
        if len(buf) >= PART or (nxt is None and (buf or sent == 0)):
            take = buf if nxt is None else buf[:PART]
            buf = buf[len(take):]
            end = sent + len(take) - 1
            rng = f"bytes {sent}-{end}/{size}" if take else f"bytes */{size}"
            r = await _call("PUT", url, content=take, headers={"Content-Range": rng})
            if r.status_code not in (200, 201, 308):
                raise DriveError(f"Falha no envio ao Drive ({r.status_code})")
            sent = end + 1
            if r.status_code in (200, 201):
                return r.json().get("id", "")
        if nxt is None and not buf:
            raise DriveError("O Drive não confirmou o arquivo")


def download_sync(file_id: str, chunk_size: int = 1024 * 1024):
    """Sync stream of a Drive file (backups saved only in the Drive), for restore and download."""
    import requests
    tok = requests.post(CONNECTORS_BASE.rstrip("/") + "/connectors/v2/access-token", timeout=15,
                        headers={"Authorization": f"Bearer {os.environ['EMERGENT_LLM_KEY']}"}, json={"connection_id": connection_id()})
    if tok.status_code != 200:
        raise DriveError("Reconecte o Google Drive para baixar este backup")
    r = requests.get(f"https://www.googleapis.com/drive/v3/files/{file_id}", params={"alt": "media"}, stream=True, timeout=120,
                     headers={"Authorization": f"Bearer {tok.json()['access_token']}"})
    if r.status_code != 200:
        raise DriveError(f"O Google Drive não entregou o backup ({r.status_code})")
    yield from r.iter_content(chunk_size)
