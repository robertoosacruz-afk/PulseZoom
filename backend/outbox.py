"""Queues of work for the replica that owns the WhatsApp socket (outgoing messages and bridge commands)."""
import uuid

from fastapi import HTTPException

from core import CURRENT_COMPANY, DEFAULT_COMPANY, db, now_iso


def _company_number() -> None:
    """Only Empresa 1 has a WhatsApp number until each company connects its own (Fase 3)."""
    if (CURRENT_COMPANY.get() or DEFAULT_COMPANY) != DEFAULT_COMPANY:
        raise HTTPException(409, "A conexão do WhatsApp da sua empresa chega na próxima atualização.")


async def _queue(conv_id: str, message_id: str, jid: str, **payload) -> None:
    _company_number()
    await db.wa_outbox.insert_one({"_id": uuid.uuid4().hex, "conversation_id": conv_id, "message_id": message_id,
                                   "jid": jid, "status": "queued", "created_at": now_iso(), **payload})


async def enqueue_text(conv_id: str, message_id: str, jid: str, text: str, **extra) -> None:
    await _queue(conv_id, message_id, jid, text=text, **extra)


async def enqueue_file(conv_id: str, message_id: str, jid: str, attachment: dict, caption: str,
                       voice: bool = False, seconds: int = 0, **extra) -> None:
    await _queue(conv_id, message_id, jid, attachment=attachment, caption=caption, voice=voice, seconds=seconds, **extra)


async def enqueue_contact(conv_id: str, message_id: str, jid: str, name: str, phone: str, **extra) -> None:
    await _queue(conv_id, message_id, jid, contact={"name": name, "phone": phone}, **extra)


async def enqueue_command(cmd: str, **extra) -> None:
    _company_number()
    await db.wa_commands.insert_one({"_id": uuid.uuid4().hex, "cmd": cmd, "status": "queued", "created_at": now_iso(), **extra})


async def enqueue_action(conv_id: str, message_id: str, jid: str, action: str, target_wa_id: str, text: str = "",
                         media_kind: str | None = None, **extra) -> None:
    """Edit ("edit"), delete for everyone ("revoke") or react to ("react") a message already on WhatsApp."""
    await _queue(conv_id, message_id, jid, action=action, target_wa_id=target_wa_id, text=text, media_kind=media_kind, **extra)
