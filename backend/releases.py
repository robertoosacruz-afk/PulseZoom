"""Hosted side of self-hosted auto-updates: client servers fetch the newest installer package from here."""

import hashlib
import hmac
import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

RELEASE_DIR = Path(__file__).parent / "release"
router = APIRouter(prefix="/api/releases")


def _check(request: Request) -> None:
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    expected = (RELEASE_DIR / "token.sha256").read_text().strip() if (RELEASE_DIR / "token.sha256").exists() else ""
    if not (token and expected and hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), expected)):
        raise HTTPException(401, "unauthorized")


@router.get("/latest")
def latest(request: Request):
    _check(request)
    meta = RELEASE_DIR / "version.json"
    if not meta.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return json.loads(meta.read_text())


@router.get("/download")
def download(request: Request):
    _check(request)
    pkg = RELEASE_DIR / "pulsezoom-instalador.zip"
    if not pkg.exists():
        raise HTTPException(404, "Nenhuma versão publicada")
    return FileResponse(pkg, media_type="application/zip", filename="pulsezoom-instalador.zip")
