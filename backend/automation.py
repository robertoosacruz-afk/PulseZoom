import asyncio
import copy
import re
from dataclasses import dataclass
import secrets
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from response_time import end_wait, is_fresh_contact, start_wait
from core import CURRENT_COMPANY, DEFAULT_COMPANY, db, new_id, now_iso, phone_key
from realtime import notify

AUTO_REPLY_COOLDOWN = timedelta(hours=12)
PIX_COOLDOWN = timedelta(minutes=30)
_rng = secrets.SystemRandom()

DEFAULT_SETTINGS = {
    "distribution": {"enabled": True, "mode": "least_busy"},
    "business_hours": {
        "enabled": False,
        "timezone": "America/Sao_Paulo",
        "days": [{"day": i, "open": i < 5, "start": "08:00", "end": "18:00"} for i in range(7)],
        "message": "Olá! Recebemos sua mensagem. Nosso horário de atendimento é de segunda a sexta, das 8h às 18h. Assim que a equipe voltar, responderemos por aqui.",
    },
    "outage": {
        "enabled": False,
        "message": "Olá! Estamos com uma instabilidade no sistema neste momento e nossa equipe já está trabalhando para resolver. Assim que normalizar, avisaremos por aqui. Obrigado pela paciência!",
        "started_at": None,
        "back_enabled": True,
        "back_message": "Olá! O sistema foi normalizado e já está funcionando. Obrigado pela paciência! Se precisar de algo, é só responder aqui.",
        "templates": [
            {"name": "Queda", "message": "Olá! Estamos com uma instabilidade no sistema neste momento e nossa equipe já está trabalhando para resolver. Assim que normalizar, avisaremos por aqui. Obrigado pela paciência!"},
            {"name": "Manutenção", "message": "Olá! Estamos fazendo uma manutenção programada para melhorar o serviço. Alguns recursos podem ficar fora do ar por alguns minutos. Avisaremos assim que terminar."},
            {"name": "Feriado", "message": "Olá! Hoje é feriado e a equipe está com atendimento reduzido. Sua mensagem foi recebida e responderemos assim que possível."},
        ],
    },
    "greeting": {"enabled": False, "message": "Oi! Já vamos te atender."},
    "pix_reply": {"enabled": False, "quick_reply_id": None, "keywords": "pix"},
    "wait_alert": {"enabled": True, "minutes": 5},
    "goals": {"fast": {"enabled": True, "pct": 90}, "avg": {"enabled": True, "minutes": 5}, "count": {"enabled": True, "n": 30}},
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
        loads.append((n, _rng.random(), u))
    return min(loads, key=lambda t: (t[0], t[1]))[2]


async def auto_assign(conv_id: str, settings: dict) -> None:
    dist = settings["distribution"]
    if not dist.get("enabled"):
        return
    conv = await db.conversations.find_one({"_id": conv_id}, {"company_id": 1}) or {}
    token = CURRENT_COMPANY.set(conv.get("company_id") or DEFAULT_COMPANY)  # only the chat's own team
    try:
        user = await pick_attendant(dist.get("mode", "least_busy"))
    finally:
        CURRENT_COMPANY.reset(token)
    if user:
        await db.conversations.update_one(
            {"_id": conv_id},
            {"$set": {"assigned_to": user["_id"], "assigned_to_name": user.get("name") or user.get("email")}},
        )


@dataclass
class Inbound:
    """A message arriving from WhatsApp (or the simulator). group_name marks a group chat; from_me a reply typed on the phone."""
    text: str
    name: str | None = None
    phone: str | None = None
    jid: str | None = None
    alt_jid: str | None = None
    conversation_id: str | None = None
    attachment: dict | None = None
    contact: dict | None = None
    wa_id: str | None = None
    allow_auto_reply: bool = True
    group_name: str | None = None
    sender_name: str | None = None
    from_me: bool = False
    quoted_wa_id: str | None = None
    quoted_text: str | None = None
    sender_jid: str | None = None

    @property
    def is_group(self) -> bool:
        return self.group_name is not None

    @property
    def phone_key(self) -> str | None:
        return None if self.is_group else phone_key(self.phone)


def _preview(msg: Inbound) -> str:
    a = msg.attachment
    text = msg.text or (ATTACHMENT_LABELS[a["kind"]] + (f" {a['filename']}" if a["kind"] == "document" else "") if a else "")
    return f"{msg.sender_name}: {text}" if msg.is_group and msg.sender_name and not msg.from_me else text


async def _find_conversation(msg: Inbound) -> dict | None:
    if msg.conversation_id:
        return await db.conversations.find_one({"_id": msg.conversation_id})
    if msg.jid:
        conv = await db.conversations.find_one({"customer_jid": {"$in": [j for j in (msg.jid, msg.alt_jid) if j]}})
        if conv:
            return conv
    if msg.phone_key:  # same customer under another JID form (e.g. @lid) or a chat opened from the contact book
        return await db.conversations.find_one({"phone_key": msg.phone_key, "is_group": {"$ne": True}})
    return None


def pretty_phone(phone: str | None) -> str:
    d = re.sub(r"\D", "", phone or "")
    if d.startswith("55") and len(d) in (12, 13):
        return f"+55 {d[2:4]} {d[4:-4]}-{d[-4:]}"
    return f"+{d}" if d else ""


def unknown_name(phone: str | None, push: str | None) -> str:
    """Name for a number not in Clientes: the phone first, then the WhatsApp profile name."""
    p = pretty_phone(phone)
    digits = re.sub(r"\D", "", phone or "")
    if push and digits and re.sub(r"\D", "", push) == digits:
        push = None
    return f"{p} · {push}" if p and push else p or push or "Novo contato"


async def save_caller_contact(phone: str) -> None:
    """Someone called: keep the number in Clientes so it can be found later."""
    pk = phone_key(phone)
    if not pk or await db.contacts.find_one({"phone_key": pk}, {"_id": 1}):
        return
    doc = {"_id": new_id(), "name": pretty_phone(phone), "phone": phone, "device": "", "app": "", "mac": "", "key": "",
           "client_type": None, "points": None, "has_cell_point": None, "notes": "Salvo a partir de uma ligação recebida",
           "phone_key": pk, "source": "call", "created_at": now_iso(), "updated_at": now_iso()}
    try:
        await db.contacts.insert_one(doc)
    except DuplicateKeyError:
        pass


async def _refresh_unknown(conv: dict, msg: Inbound) -> None:
    """Chats with numbers that are not in Clientes always show the number (plus the profile name)."""
    pk = msg.phone_key
    if msg.from_me or not pk:
        return
    patch = {} if conv.get("customer_phone") else {"customer_phone": msg.phone, "phone_key": pk}
    if not await db.contacts.find_one({"phone_key": pk}, {"_id": 1}) and pk[-8:] not in re.sub(r"\D", "", conv.get("customer_name") or ""):
        patch["customer_name"] = unknown_name(msg.phone, msg.name)
    if patch:
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": patch})
        conv.update(patch)


async def _create_conversation(msg: Inbound) -> dict:
    pk = msg.phone_key
    saved = await db.contacts.find_one({"phone_key": pk}) if pk else None
    pn_alt = msg.alt_jid if msg.alt_jid and msg.alt_jid.endswith("@s.whatsapp.net") else None
    conv = {
        "_id": new_id(), "customer_name": msg.group_name or (saved or {}).get("name") or unknown_name(msg.phone, msg.name),
        "customer_phone": "" if msg.is_group else msg.phone or "", "phone_key": pk, "customer_jid": pn_alt or msg.jid,
        "customer_avatar": None, "is_group": msg.is_group, "status": "open", "assigned_to": None, "assigned_to_name": None,
        "tags": [], "unread": 0, "last_message": "", "last_message_at": now_iso(), "created_at": now_iso(),
        "new_client": not msg.is_group and not msg.from_me,  # first contact: listed under "Novos clientes" until resolved
        "company_id": "company_1",  # Fase 3 will set the company of the WhatsApp number that received it
    }
    if not msg.jid:
        await db.conversations.insert_one(conv)
        return conv
    try:  # atomic: racing messages from the same chat must land in one conversation
        return await db.conversations.find_one_and_update(
            {"customer_jid": conv["customer_jid"]}, {"$setOnInsert": conv}, upsert=True, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        return await db.conversations.find_one({"customer_jid": conv["customer_jid"]})


async def _conversation_for(msg: Inbound) -> dict:
    conv = await _find_conversation(msg)
    if not conv:
        return await _create_conversation(msg)
    if msg.is_group and msg.group_name and conv.get("customer_name") != msg.group_name:
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"customer_name": msg.group_name}})
    elif not msg.is_group:
        await _refresh_unknown(conv, msg)
    return conv


async def _reply_ref(conv_id: str, msg: Inbound) -> dict | None:
    if not msg.quoted_wa_id:
        return None
    q = await db.messages.find_one({"conversation_id": conv_id, "wa_id": msg.quoted_wa_id})
    if q:
        return {"id": q["_id"], "text": q.get("text") or (ATTACHMENT_LABELS.get((q.get("attachment") or {}).get("kind"), "") if q.get("attachment") else ""),
                "author_name": q.get("author_name"), "author": q.get("author")}
    return {"id": None, "text": msg.quoted_text or "Mensagem", "author_name": None, "author": None}


async def _store_message(conv: dict, msg: Inbound) -> bool:
    created = now_iso()
    if msg.from_me:  # typed straight on the WhatsApp phone/app, outside Pulse Zoom
        author, author_name, extra = "attendant", "WhatsApp (celular)", {"delivery": "sent"}
        patch, inc = {"last_from": "attendant", "unread": 0}, {}
    else:
        author, author_name, extra = "customer", (msg.sender_name or "Participante") if msg.is_group else conv["customer_name"], {}
        patch, inc = {"last_from": "customer"}, {"$inc": {"unread": 1}}
        if conv.get("status") == "resolved":
            patch["status"] = "open"
    await db.messages.insert_one({
        "_id": new_id(), "conversation_id": conv["_id"], "company_id": conv.get("company_id", "company_1"), "author": author, "author_id": None, "author_name": author_name,
        "text": msg.text or "", "attachment": msg.attachment, "contact": msg.contact, "wa_id": msg.wa_id,
        "reply_to": await _reply_ref(conv["_id"], msg), "sender_jid": msg.sender_jid, "created_at": created, **extra,
    })
    await db.conversations.update_one(
        {"_id": conv["_id"]}, {"$set": {**patch, "last_message": _preview(msg), "last_message_at": created}, **inc})
    if msg.is_group:
        return False
    if msg.from_me:
        await end_wait(conv["_id"], None, "WhatsApp (celular)")
        return False
    return await start_wait(conv, created)


async def _outage_reply_for(conv: dict, msg: Inbound, settings: dict) -> str | None:
    """While the outage notice is on, each customer gets it once (on their first message since it was turned on)."""
    out = settings["outage"]
    if not (msg.allow_auto_reply and out.get("enabled") and out.get("started_at")):
        return None
    res = await db.conversations.update_one(
        {"_id": conv["_id"], "$or": [{"outage_notified_at": {"$exists": False}}, {"outage_notified_at": {"$lt": out["started_at"]}}]},
        {"$set": {"outage_notified_at": now_iso()}})
    if not res.modified_count:
        return None
    await db.outage_rounds.update_one({"_id": out["started_at"]}, {"$inc": {"notified": 1}}, upsert=True)
    return out["message"]


def _fold(s: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", (s or "").lower()) if unicodedata.category(c) != "Mn")


def asks_pix(text: str, keywords: str) -> bool:
    words = [w for w in (_fold(k).strip() for k in (keywords or "").split(",")) if w]
    t = _fold(text)
    return any(re.search(rf"(?<!\w){re.escape(w)}(?!\w)", t) for w in words)


async def _pix_reply_for(conv: dict, msg: Inbound, settings: dict) -> str | None:
    """Customer asks for the Pix: send the chosen quick reply's text (at most once every 30 min per chat)."""
    p = settings.get("pix_reply") or {}
    if not (msg.allow_auto_reply and p.get("enabled") and p.get("quick_reply_id") and asks_pix(msg.text, p.get("keywords"))):
        return None
    q = await db.quick_replies.find_one({"_id": p["quick_reply_id"]}, {"content": 1})
    if not (q and (q.get("content") or "").strip()):
        return None
    since = (datetime.now(timezone.utc) - PIX_COOLDOWN).isoformat()
    res = await db.conversations.update_one({"_id": conv["_id"], "$or": [{"last_pix_reply_at": {"$exists": False}}, {"last_pix_reply_at": {"$lt": since}}]},
                                            {"$set": {"last_pix_reply_at": now_iso()}})
    return q["content"].strip() if res.modified_count else None


async def _auto_reply_for(conv: dict, msg: Inbound, settings: dict, greet: bool = False) -> str | None:
    if settings["outage"].get("enabled"):
        return await _outage_reply_for(conv, msg, settings)
    pix = await _pix_reply_for(conv, msg, settings)
    if pix:
        return pix
    bh = settings["business_hours"]
    if not (msg.allow_auto_reply and bh.get("enabled") and not is_open_now(bh)):
        g = settings["greeting"]  # instant "we'll be right with you" on a fresh contact, during opening hours
        if greet and msg.allow_auto_reply and g.get("enabled") and (g.get("message") or "").strip():
            return g["message"].strip()
        return None
    last = conv.get("last_auto_reply_at")
    if last and datetime.fromisoformat(last) >= datetime.now(timezone.utc) - AUTO_REPLY_COOLDOWN:
        return None
    await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"last_auto_reply_at": now_iso()}})
    return bh["message"]


async def ingest_customer_message(msg: Inbound) -> tuple[str, str | None]:
    """Stores an inbound message. Returns (conversation_id, auto_reply_text_or_None).
    Groups and phone replies get no auto-reply or auto-assignment."""
    if msg.wa_id and await db.messages.find_one({"wa_id": msg.wa_id}):
        return "", None
    conv = await _conversation_for(msg)
    fresh = is_fresh_contact(conv)
    new_wait = await _store_message(conv, msg)
    auto_reply = None
    if not (msg.is_group or msg.from_me):
        settings = await get_settings()
        if not conv.get("assigned_to"):
            await auto_assign(conv["_id"], settings)
        auto_reply = await _auto_reply_for(conv, msg, settings, greet=new_wait and fresh)
        from push import notify_new_message
        fresh_conv = await db.conversations.find_one({"_id": conv["_id"]}, {"assigned_to": 1, "customer_name": 1}) or conv
        asyncio.create_task(notify_new_message(fresh_conv, _preview(msg)))
    await notify(conv["_id"], "message", "attendant" if msg.from_me else "customer")
    return conv["_id"], auto_reply


async def store_system_message(conv_id: str, text: str, author: str = "bot", delivery: str = "local",
                               wa_id: str | None = None, extra: dict | None = None) -> str:
    created = now_iso()
    mid = new_id()
    await db.messages.insert_one({
        **(extra or {}), "_id": mid, "conversation_id": conv_id, "author": author, "author_id": None,
        "author_name": "Automático" if author == "bot" else "Sistema", "text": text,
        "delivery": delivery, "created_at": created, **({"wa_id": wa_id} if wa_id else {}),
    })
    if author == "bot":
        await db.conversations.update_one({"_id": conv_id}, {"$set": {"last_message": text, "last_message_at": created}})
    await notify(conv_id, "message", author)
    return mid


async def release_outage_claim(conv_id: str) -> None:
    """The outage notice did not reach the customer: let their next message try again and keep the report honest."""
    out = (await get_settings())["outage"]
    if not (out.get("enabled") and out.get("started_at")):
        return
    res = await db.conversations.update_one({"_id": conv_id, "outage_notified_at": {"$gte": out["started_at"]}},
                                            {"$unset": {"outage_notified_at": ""}})
    if res.modified_count:
        await db.outage_rounds.update_one({"_id": out["started_at"]}, {"$inc": {"notified": -1}})


SIGNATURE_PREFIX = re.compile(r"^\*[^*\n]{1,80} \| [^*\n]{1,40}:\*\n?")


async def apply_remote_reaction(wa_id: str, emoji: str, from_me: bool) -> None:
    """A reaction made on WhatsApp itself: by the customer, or by us on the phone."""
    msg = await db.messages.find_one({"wa_id": wa_id}, {"conversation_id": 1, "team_reaction": 1})
    if not msg or (from_me and (msg.get("team_reaction") or {}).get("emoji", "") == emoji):
        return
    field = "team_reaction" if from_me else "customer_reaction"
    update = {"$set": {field: {"emoji": emoji, "by": "WhatsApp" if from_me else "Cliente"}}} if emoji else {"$unset": {field: ""}}
    await db.messages.update_one({"_id": msg["_id"]}, update)
    await notify(msg["conversation_id"], "delivery")


async def apply_remote_change(wa_id: str, new_text: str | None) -> None:
    """A message was edited (new_text) or deleted for everyone (None) on WhatsApp itself."""
    msg = await db.messages.find_one({"wa_id": wa_id})
    if not msg or msg.get("deleted"):
        return
    if new_text is not None:
        text = SIGNATURE_PREFIX.sub("", new_text, count=1)
        if text == msg.get("text"):
            return
        patch = {"text": text, "edited": True, "edited_at": now_iso()}
    elif msg.get("author") == "customer":
        patch = {"customer_deleted": True, "deleted_at": now_iso()}
    else:
        patch = {"deleted": True, "deleted_at": now_iso(), "text": ""}
    await db.messages.update_one({"_id": msg["_id"]}, {"$set": patch})
    await notify(msg["conversation_id"], "delivery")
