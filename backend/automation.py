import copy
import random
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from core import db, new_id, now_iso, phone_key
from realtime import notify

AUTO_REPLY_COOLDOWN = timedelta(hours=12)

DEFAULT_SETTINGS = {
    "distribution": {"enabled": True, "mode": "least_busy"},
    "business_hours": {
        "enabled": False,
        "timezone": "America/Sao_Paulo",
        "days": [{"day": i, "open": i < 5, "start": "08:00", "end": "18:00"} for i in range(7)],
        "message": "Olá! Recebemos sua mensagem. Nosso horário de atendimento é de segunda a sexta, das 8h às 18h. Assim que a equipe voltar, responderemos por aqui.",
    },
    "calls": {
        "block": True,
        "message": "Olá! Não atendemos ligações por aqui. Por favor, envie sua dúvida por mensagem que respondemos em instantes.",
    },
}

ATTACHMENT_LABELS = {"image": "[Foto]", "video": "[Vídeo]", "audio": "[Áudio]", "document": "[Documento]"}


async def get_settings() -> dict:
    doc = await db.settings.find_one({"_id": "global"}) or {}
    merged = copy.deepcopy(DEFAULT_SETTINGS)
    for key in merged:
        if isinstance(doc.get(key), dict):
            merged[key].update(doc[key])
    return merged


async def save_settings(data: dict) -> dict:
    await db.settings.update_one({"_id": "global"}, {"$set": data}, upsert=True)
    return await get_settings()


def is_open_now(bh: dict, at: datetime | None = None) -> bool:
    try:
        tz = ZoneInfo(bh.get("timezone") or "America/Sao_Paulo")
    except Exception:
        tz = ZoneInfo("America/Sao_Paulo")
    local = (at or datetime.now(timezone.utc)).astimezone(tz)
    day = next((d for d in bh["days"] if d["day"] == local.weekday()), None)
    if not day or not day.get("open"):
        return False
    hhmm = local.strftime("%H:%M")
    return day["start"] <= hhmm < day["end"]


async def pick_attendant(mode: str) -> dict | None:
    users = await db.users.find({"available": {"$ne": False}, "status": {"$nin": ["pending", "blocked"]}, "invited": {"$ne": True}}).sort("created_at", 1).to_list(200)
    if not users:
        return None
    if mode == "round_robin":
        state = await db.settings.find_one({"_id": "rr_state"}) or {}
        ids = [u["_id"] for u in users]
        last = state.get("last_user_id")
        nxt = users[(ids.index(last) + 1) % len(users)] if last in ids else users[0]
        await db.settings.update_one({"_id": "rr_state"}, {"$set": {"last_user_id": nxt["_id"]}}, upsert=True)
        return nxt
    loads = []
    for u in users:
        n = await db.conversations.count_documents({"assigned_to": u["_id"], "status": {"$ne": "resolved"}})
        loads.append((n, random.random(), u))
    return min(loads, key=lambda t: (t[0], t[1]))[2]


async def auto_assign(conv_id: str, settings: dict) -> None:
    dist = settings["distribution"]
    if not dist.get("enabled"):
        return
    user = await pick_attendant(dist.get("mode", "least_busy"))
    if user:
        await db.conversations.update_one(
            {"_id": conv_id},
            {"$set": {"assigned_to": user["_id"], "assigned_to_name": user.get("name") or user.get("email")}},
        )


async def ingest_customer_message(
    *, text: str, name: str | None = None, phone: str | None = None, jid: str | None = None,
    conversation_id: str | None = None, attachment: dict | None = None, wa_id: str | None = None,
    allow_auto_reply: bool = True, group_name: str | None = None, sender_name: str | None = None,
    contact: dict | None = None, alt_jid: str | None = None, from_me: bool = False,
) -> tuple[str, str | None]:
    """Stores an inbound customer message. Returns (conversation_id, auto_reply_text_or_None).
    group_name marks a WhatsApp group: no auto-reply, no auto-assignment, sender shown per message."""
    is_group = group_name is not None
    if wa_id and await db.messages.find_one({"wa_id": wa_id}):
        return "", None
    conv = None
    if conversation_id:
        conv = await db.conversations.find_one({"_id": conversation_id})
    elif jid:
        conv = await db.conversations.find_one({"customer_jid": {"$in": [j for j in (jid, alt_jid) if j]}})
    pk = None if is_group else phone_key(phone)
    if not conv and pk:  # same customer under another JID form (e.g. @lid) or a chat opened from the contact book
        conv = await db.conversations.find_one({"phone_key": pk, "is_group": {"$ne": True}})
    if not conv:
        saved = await db.contacts.find_one({"phone_key": pk}) if pk else None
        conv = {
            "_id": new_id(),
            "customer_name": group_name or (saved or {}).get("name") or name or phone or "Novo contato",
            "customer_phone": "" if is_group else phone or "",
            "phone_key": pk,
            "customer_jid": alt_jid if alt_jid and alt_jid.endswith("@s.whatsapp.net") else jid,
            "customer_avatar": None,
            "is_group": is_group,
            "status": "open",
            "assigned_to": None,
            "assigned_to_name": None,
            "tags": [],
            "unread": 0,
            "last_message": "",
            "last_message_at": now_iso(),
            "created_at": now_iso(),
        }
        if jid:  # atomic: racing messages from the same chat must land in one conversation
            try:
                conv = await db.conversations.find_one_and_update(
                    {"customer_jid": conv["customer_jid"]}, {"$setOnInsert": conv}, upsert=True,
                    return_document=ReturnDocument.AFTER)
            except DuplicateKeyError:
                conv = await db.conversations.find_one({"customer_jid": conv["customer_jid"]})
        else:
            await db.conversations.insert_one(conv)
    elif is_group and group_name and conv.get("customer_name") != group_name:
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"customer_name": group_name}})

    created = now_iso()
    if from_me:  # typed straight on the WhatsApp phone/app, outside Pulse Zoom
        await db.messages.insert_one({
            "_id": new_id(), "conversation_id": conv["_id"], "author": "attendant", "author_id": None,
            "author_name": "WhatsApp (celular)", "text": text or "", "attachment": attachment, "contact": contact,
            "wa_id": wa_id, "delivery": "sent", "created_at": created,
        })
        preview = text or (ATTACHMENT_LABELS[attachment["kind"]] if attachment else "")
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {
            "last_message": preview, "last_message_at": created, "last_from": "attendant", "unread": 0}})
        await notify(conv["_id"], "message", "attendant")
        return conv["_id"], None
    await db.messages.insert_one({
        "_id": new_id(), "conversation_id": conv["_id"], "author": "customer", "author_id": None,
        "author_name": (sender_name or "Participante") if is_group else conv["customer_name"], "text": text or "",
        "attachment": attachment, "contact": contact, "wa_id": wa_id, "created_at": created,
    })
    preview = text or (ATTACHMENT_LABELS[attachment["kind"]] + (f" {attachment['filename']}" if attachment["kind"] == "document" else "") if attachment else "")
    if is_group and sender_name:
        preview = f"{sender_name}: {preview}"
    patch = {"last_message": preview, "last_message_at": created, "last_from": "customer"}
    if conv.get("status") == "resolved":
        patch["status"] = "open"
    await db.conversations.update_one({"_id": conv["_id"]}, {"$set": patch, "$inc": {"unread": 1}})

    if is_group:
        await notify(conv["_id"], "message", "customer")
        return conv["_id"], None

    settings = await get_settings()
    if not conv.get("assigned_to"):
        await auto_assign(conv["_id"], settings)

    auto_reply = None
    bh = settings["business_hours"]
    if allow_auto_reply and bh.get("enabled") and not is_open_now(bh):
        last = conv.get("last_auto_reply_at")
        if not last or datetime.fromisoformat(last) < datetime.now(timezone.utc) - AUTO_REPLY_COOLDOWN:
            auto_reply = bh["message"]
            await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"last_auto_reply_at": now_iso()}})
    await notify(conv["_id"], "message", "customer")
    return conv["_id"], auto_reply


async def store_system_message(conv_id: str, text: str, author: str = "bot", delivery: str = "local") -> None:
    created = now_iso()
    await db.messages.insert_one({
        "_id": new_id(), "conversation_id": conv_id, "author": author, "author_id": None,
        "author_name": "Automático" if author == "bot" else "Sistema", "text": text,
        "delivery": delivery, "created_at": created,
    })
    if author == "bot":
        await db.conversations.update_one({"_id": conv_id}, {"$set": {"last_message": text, "last_message_at": created}})
    await notify(conv_id, "message", author)
