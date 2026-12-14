"""Post a WhatsApp Status (text, photo or video) from the company's connected number."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from core import db, new_id, now_iso
from outbox import enqueue_file, enqueue_text
from storage import MAX_FILE_BYTES, save_file

STATUS_JID = "status@broadcast"
COLORS = {"verde": 0xFF128C7E, "azul": 0xFF1E6FD9, "roxo": 0xFF7E57C2, "vermelho": 0xFFC62828, "laranja": 0xFFEF6C00, "preto": 0xFF111111}
MEDIA = ("image/", "video/")


def router(team_user) -> APIRouter:
    r = APIRouter(prefix="/whatsapp/status")

    @r.get("")
    async def list_posts():
        posts = await db.wa_status_posts.find({}).sort("created_at", -1).to_list(30)
        return [{**{k: v for k, v in p.items() if k != "_id"}, "id": p["_id"]} for p in posts]

    @r.post("")
    async def post_status(text: str = Form("", max_length=700), color: str = Form("verde"), file: UploadFile | None = File(None),
                          at: str = Form(""), user=Depends(team_user)):
        """at: ISO date-time with offset (empty = now). Scheduled posts wait in the send queue until that moment."""
        text = text.strip()
        when = None
        if at:
            try:
                when = datetime.fromisoformat(at).astimezone(timezone.utc)
            except ValueError:
                raise HTTPException(422, "Data e hora inválidas")
            if when <= datetime.now(timezone.utc):
                raise HTTPException(400, "Escolha um horário no futuro")
        conn = await db.wa_connection.find_one({"_id": "singleton"}) or {}
        if not when and conn.get("status") != "connected":
            raise HTTPException(400, "Conecte o WhatsApp da empresa (menu Conexão) para postar status.")
        if not text and not file:
            raise HTTPException(422, "Escreva um texto ou escolha uma foto ou vídeo")
        pid = new_id()
        sched = {"created_at": when.isoformat()} if when else {}
        doc = {"_id": pid, "text": text, "kind": "text", "status": "scheduled" if when else "queued", "created_at": now_iso(),
               "scheduled_for": when.isoformat() if when else None, "created_by_name": user.get("name") or user.get("email")}
        if file:
            if not (file.content_type or "").startswith(MEDIA):
                raise HTTPException(415, "Envie uma foto ou um vídeo")
            data = await file.read()
            if len(data) > MAX_FILE_BYTES:
                raise HTTPException(413, "Arquivo grande demais")
            att = await save_file(data, file.filename or "status", file.content_type, uploaded_by=str(user["_id"]))
            doc.update(kind=att["kind"], attachment=att)
            await db.wa_status_posts.insert_one(doc)
            await enqueue_file(None, None, STATUS_JID, att, text, status_post_id=pid, **sched)
        else:
            await db.wa_status_posts.insert_one({**doc, "color": color if color in COLORS else "verde"})
            await enqueue_text(None, None, STATUS_JID, text, status_post_id=pid, status_bg=COLORS.get(color, COLORS["verde"]), **sched)
        return {"id": pid, "status": doc["status"]}

    @r.delete("/{pid}")
    async def cancel_scheduled(pid: str, user=Depends(team_user)):
        res = await db.wa_status_posts.update_one({"_id": pid, "status": "scheduled"}, {"$set": {"status": "cancelled"}})
        if not res.modified_count:
            raise HTTPException(400, "Só dá para cancelar um status que ainda está agendado")
        await db.wa_outbox.update_many({"status_post_id": pid, "status": "queued"}, {"$set": {"status": "cancelled"}})
        return {"ok": True}

    return r
