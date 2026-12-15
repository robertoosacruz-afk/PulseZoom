"""Post a WhatsApp Status (text, photo or video) from the company's connected number."""
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from core import db, new_id, now_iso
from outbox import enqueue_file, enqueue_text
from storage import MAX_FILE_BYTES, save_file

STATUS_JID = "status@broadcast"
COLORS = {"verde": 0xFF128C7E, "azul": 0xFF1E6FD9, "roxo": 0xFF7E57C2, "vermelho": 0xFFC62828, "laranja": 0xFFEF6C00, "preto": 0xFF111111}
MEDIA = ("image/", "video/")


TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
TZ = ZoneInfo("America/Sao_Paulo")


async def queue_post(content: dict, when: datetime | None, repeat_id: str | None = None) -> str:
    """One status post in the send queue (now, or waiting until `when`)."""
    pid = new_id()
    sched = {"created_at": when.isoformat()} if when else {}
    doc = {"_id": pid, **content, "status": "scheduled" if when else "queued", "created_at": now_iso(),
           "scheduled_for": when.isoformat() if when else None, "repeat_id": repeat_id}
    await db.wa_status_posts.insert_one(doc)
    if content.get("attachment"):
        await enqueue_file(None, None, STATUS_JID, content["attachment"], content["text"], status_post_id=pid, **sched)
    else:
        await enqueue_text(None, None, STATUS_JID, content["text"], status_post_id=pid, status_bg=COLORS[content.get("color") or "verde"], **sched)
    return pid


def next_run(days: list[int], hm: str, after: datetime | None = None) -> datetime:
    now = (after or datetime.now(timezone.utc)).astimezone(TZ)
    h, m = map(int, hm.split(":"))
    for d in range(8):
        c = (now + timedelta(days=d)).replace(hour=h, minute=m, second=0, microsecond=0)
        if c.weekday() in days and c > now + timedelta(minutes=1):
            return c.astimezone(timezone.utc)
    raise ValueError("no day")


async def schedule_next(rep: dict) -> str:
    content = {k: rep.get(k) for k in ("text", "kind", "color", "attachment", "created_by_name") if rep.get(k) is not None}
    return await queue_post(content, next_run(rep["days"], rep["time"]), rep["_id"])


async def ensure_repeats() -> None:
    """Cron (every 15 min, per company): each active weekly repeat always has its next post waiting in the queue."""
    async for rep in db.wa_status_repeats.find({"active": True}):
        if not await db.wa_status_posts.find_one({"repeat_id": rep["_id"], "status": "scheduled"}, {"_id": 1}):
            await schedule_next(rep)


def router(team_user) -> APIRouter:
    r = APIRouter(prefix="/whatsapp/status", dependencies=[Depends(team_user)])  # signed-in team only; also sets the company scope

    @r.get("")
    async def list_posts():
        posts = await db.wa_status_posts.find({}).sort("created_at", -1).to_list(30)
        return [{**{k: v for k, v in p.items() if k != "_id"}, "id": p["_id"]} for p in posts]

    @r.post("")
    async def post_status(text: str = Form("", max_length=700), color: str = Form("verde"), file: UploadFile | None = File(None),
                          at: str = Form(""), repeat_days: str = Form(""), repeat_time: str = Form(""), gallery_id: str = Form(""),
                          user=Depends(team_user)):
        """at: ISO date-time (empty = now). repeat_days "0,2,4" (Mon=0) + repeat_time "HH:MM": posts again on those days, every week."""
        text = text.strip()
        days = sorted({int(d) for d in repeat_days.split(",") if d.strip().isdigit() and int(d) < 7})
        if repeat_days and not (days and TIME_RE.match(repeat_time)):
            raise HTTPException(422, "Escolha os dias e a hora da repetição")
        when = None
        if at and not days:
            try:
                when = datetime.fromisoformat(at).astimezone(timezone.utc)
            except ValueError:
                raise HTTPException(422, "Data e hora inválidas")
            if when <= datetime.now(timezone.utc):
                raise HTTPException(400, "Escolha um horário no futuro")
        conn = await db.wa_connection.find_one({"_id": "singleton"}) or {}
        if not when and not days and conn.get("status") != "connected":
            raise HTTPException(400, "Conecte o WhatsApp da empresa (menu Conexão) para postar status.")
        gm = None
        if gallery_id:  # photo/video already in the Gestão media gallery
            gm = await db.gestao_media.find_one({"_id": gallery_id, "kind": {"$in": ["image", "video"]}})
            if not gm:
                raise HTTPException(404, "Mídia da galeria não encontrada")
        if not text and not file and not gm:
            raise HTTPException(422, "Escreva um texto ou escolha uma foto ou vídeo")
        content = {"text": text, "kind": "text", "color": color if color in COLORS else "verde", "created_by_name": user.get("name") or user.get("email")}
        if file:
            if not (file.content_type or "").startswith(MEDIA):
                raise HTTPException(415, "Envie uma foto ou um vídeo")
            data = await file.read()
            if len(data) > MAX_FILE_BYTES:
                raise HTTPException(413, "Arquivo grande demais")
            att = await save_file(data, file.filename or "status", file.content_type, uploaded_by=str(user["_id"]))
            content.update(kind=att["kind"], attachment=att)
        elif gm:
            content.update(kind=gm["kind"], attachment={k: gm.get(k) for k in ("file_id", "filename", "content_type", "size", "kind")})
            await db.gestao_media.update_one({"_id": gm["_id"]}, {"$set": {"last_used_at": now_iso()}})
        if days:
            rep = {"_id": new_id(), **content, "days": days, "time": repeat_time, "active": True, "created_at": now_iso()}
            await db.wa_status_repeats.insert_one(rep)
            pid = await schedule_next(rep)
            return {"id": pid, "repeat_id": rep["_id"], "status": "scheduled"}
        pid = await queue_post(content, when)
        return {"id": pid, "status": "scheduled" if when else "queued"}

    @r.get("/repeats")
    async def list_repeats():
        reps = await db.wa_status_repeats.find({"active": True}).sort("created_at", -1).to_list(50)
        out = []
        for x in reps:
            nxt = await db.wa_status_posts.find_one({"repeat_id": x["_id"], "status": "scheduled"}, {"scheduled_for": 1})
            out.append({**{k: v for k, v in x.items() if k != "_id"}, "id": x["_id"], "next_at": (nxt or {}).get("scheduled_for")})
        return out

    @r.post("/repeats/{rid}/stop")
    async def stop_repeat(rid: str, user=Depends(team_user)):
        res = await db.wa_status_repeats.update_one({"_id": rid, "active": True}, {"$set": {"active": False, "stopped_at": now_iso(),
                                                                                           "stopped_by_name": user.get("name") or user.get("email")}})
        if not res.modified_count:
            raise HTTPException(404, "Repetição não encontrada")
        async for p in db.wa_status_posts.find({"repeat_id": rid, "status": "scheduled"}, {"_id": 1}):
            await db.wa_status_posts.update_one({"_id": p["_id"]}, {"$set": {"status": "cancelled"}})
            await db.wa_outbox.update_many({"status_post_id": p["_id"], "status": "queued"}, {"$set": {"status": "cancelled"}})
        return {"ok": True}

    @r.delete("/{pid}")
    async def cancel_scheduled(pid: str, user=Depends(team_user)):
        res = await db.wa_status_posts.update_one({"_id": pid, "status": "scheduled"}, {"$set": {"status": "cancelled"}})
        if not res.modified_count:
            raise HTTPException(400, "Só dá para cancelar um status que ainda está agendado")
        await db.wa_outbox.update_many({"status_post_id": pid, "status": "queued"}, {"$set": {"status": "cancelled"}})
        return {"ok": True}

    return r
