import asyncio
import logging
import os
import re
import shutil
import sqlite3
import tempfile
import uuid

import requests
from datetime import datetime, timedelta, timezone
from pathlib import Path

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from neonize.aioze.client import NewAClient
from neonize.aioze.events import (
    CallOfferEv, ConnectedEv, DisconnectedEv, LoggedOutEv, MessageEv, PairStatusEv, ReceiptEv, StreamReplacedEv,
)
from neonize.proto.Neonize_pb2 import GetProfilePictureParams, Receipt
from neonize.proto.Neonize_pb2 import JID
from neonize.proto.waE2E.WAWebProtobufsE2E_pb2 import (
    AudioMessage, ContactMessage, ContextInfo, DocumentMessage, ExtendedTextMessage, ImageMessage, Message, ProtocolMessage,
    VideoMessage,
)
from neonize.utils import gen_vcard
from neonize.utils.enum import MediaType

from automation import Inbound, apply_remote_change, apply_remote_reaction, save_caller_contact, get_settings, ingest_customer_message, store_system_message, release_outage_claim
from contacts import import_entries
from core import CURRENT_COMPANY, DEFAULT_COMPANY, db, now_iso, phone_key, raw_db, retire_conversation
from realtime import notify
from storage import APP_NAME, _put, open_stream, save_file

AVATAR_TTL_HOURS = 24

log = logging.getLogger("zapflow.wa")
SESSION_PATH = os.environ["WA_SESSION_DB"]
CALL_REPLY_COOLDOWN = timedelta(minutes=10)
BACKUP_INTERVAL = 60  # seconds between session backups while connected
WATCHDOG_TICK = 10
LEASE_TTL = timedelta(seconds=60)
LEASE_RENEW = 5  # seconds; renewal runs in its own loop so slow work never delays it
LEASE_SAFETY = 20  # an owner that could not renew for TTL - SAFETY seconds drops its socket first
SOCKET_STALE = timedelta(seconds=90)  # a socket not refreshed for this long is considered gone
OUTBOX_MAX_AGE = timedelta(minutes=10)
OUTBOX_WARMUP = 30  # seconds after (re)connecting before queued messages go out
OUTBOX_PACE = 1.0  # seconds between queued messages
RECONNECT_GRACE = 45  # seconds to wait for the library's own reconnect before rebuilding the client
POD_ID = uuid.uuid4().hex  # one per backend process/replica
DELIVERY_ORDER = ["queued", "sent", "delivered", "read"]
RECEIPT_STATES = {Receipt.DELIVERED: "delivered", Receipt.READ: "read", Receipt.PLAYED: "read"}


def session_path(cid: str) -> str:
    """Empresa 1 keeps its original session file; every other company has its own next to it."""
    return SESSION_PATH if cid == DEFAULT_COMPANY else str(Path(SESSION_PATH).parent / f"wa-{cid}.db")


def _snapshot_sqlite(path: str) -> str:
    """Consistent copy of the live sqlite session (safe while whatsmeow is writing)."""
    dest = path + ".snapshot"
    if os.path.exists(dest):
        os.remove(dest)
    try:
        src, dst = sqlite3.connect(f"file:{path}?mode=ro", uri=True), sqlite3.connect(dest)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
    except sqlite3.Error as e:
        log.warning("sqlite online backup failed (%s); copying the file", e)
        shutil.copyfile(path, dest)
    return dest


def _write_stream(resp, path: str) -> None:
    with open(path, "wb") as fh:
        for chunk in resp.iter_content(chunk_size=1024 * 256):
            fh.write(chunk)


def make_jid(jid: str) -> JID:
    user, server = jid.split("@", 1)
    return JID(User=user, Server=server, RawAgent=0, Device=0, Integrator=0, IsEmpty=False)


def jid_str(j) -> str:
    return f"{j.User}@{j.Server}"


async def set_state(**fields) -> None:
    await db.wa_connection.update_one({"_id": "singleton"}, {"$set": {**fields, "updated_at": now_iso()}}, upsert=True)


def extract_media(m):
    """Returns (proto_field, kind, filename, mimetype, caption) or None."""
    if m.HasField("documentWithCaptionMessage"):
        m = m.documentWithCaptionMessage.message
    if m.HasField("imageMessage"):
        x = m.imageMessage
        return "image", "foto.jpg", x.mimetype or "image/jpeg", x.caption
    if m.HasField("videoMessage"):
        x = m.videoMessage
        return "video", "video.mp4", x.mimetype or "video/mp4", x.caption
    if m.HasField("audioMessage"):
        x = m.audioMessage
        mime = (x.mimetype or "audio/ogg").split(";")[0]
        return "audio", "audio.ogg", mime, ""
    if m.HasField("documentMessage"):
        x = m.documentMessage
        return "document", x.fileName or x.title or "arquivo", x.mimetype or "application/octet-stream", x.caption
    if m.HasField("stickerMessage"):
        return "image", "figurinha.webp", "image/webp", ""
    return None


def _edited(kind: str | None, text: str) -> Message:
    """New content for an edit: plain text, or the caption of a photo / video / document."""
    if kind == "image":
        return Message(imageMessage=ImageMessage(caption=text))
    if kind == "video":
        return Message(videoMessage=VideoMessage(caption=text))
    if kind == "document":
        return Message(documentMessage=DocumentMessage(caption=text))
    return Message(conversation=text)


class WhatsAppBridge:
    """One WhatsApp number per company: its own session file, lease, connection state, outbox and commands
    (all of them limited to the company by the scoped db, because every loop and event runs with CURRENT_COMPANY=cid)."""

    def __init__(self, cid: str = DEFAULT_COMPANY):
        self.cid = cid
        self.session = session_path(cid)
        self.client: NewAClient | None = None
        self.connected = False
        self._backup_lock = asyncio.Lock()
        self._last_backup_mtime = 0.0
        self._watchdog: asyncio.Task | None = None
        self._outbox_task: asyncio.Task | None = None
        self._down_since: float | None = None  # set when a live socket dropped; cleared on reconnect
        self._group_names: dict = {}
        self.is_owner = False
        self._lease_at: float | None = None
        self._lease_task: asyncio.Task | None = None
        self._send_after = 0.0

    # ---------- session backup (Emergent Object Storage) ----------
    async def _backup_object(self) -> str:
        state = await db.wa_connection.find_one({"_id": "singleton"}) or {}
        install_id = state.get("install_id")
        if not install_id:  # unique per environment DB, so preview and production never share a session
            install_id = uuid.uuid4().hex
            await set_state(install_id=install_id)
        return f"{APP_NAME}/wa-session/{install_id}.db"

    async def backup_session(self, force: bool = False) -> None:
        if not os.path.exists(self.session):
            return
        async with self._backup_lock:
            mtime = os.path.getmtime(self.session)
            if not force and mtime <= self._last_backup_mtime:
                return
            snap = await asyncio.to_thread(_snapshot_sqlite, self.session)
            try:
                with open(snap, "rb") as fh:
                    res = await asyncio.to_thread(_put, await self._backup_object(), fh, "application/octet-stream")
            finally:
                os.remove(snap)
            self._last_backup_mtime = mtime
            await set_state(backup_path=res["path"], backup_at=now_iso())
            log.info("WhatsApp session backed up")

    async def restore_session(self) -> bool:
        """Downloads the saved session if the local file is gone (redeploy/restart)."""
        if os.path.exists(self.session):
            return True
        state = await db.wa_connection.find_one({"_id": "singleton"}) or {}
        if not (state.get("paired") and state.get("backup_path")):
            return False
        Path(self.session).parent.mkdir(parents=True, exist_ok=True)
        resp = await asyncio.to_thread(open_stream, state["backup_path"])
        tmp = self.session + ".restore"
        try:
            await asyncio.to_thread(_write_stream, resp, tmp)
            os.replace(tmp, self.session)
        finally:
            resp.close()
            if os.path.exists(tmp):
                os.remove(tmp)
        self._last_backup_mtime = os.path.getmtime(self.session)
        log.info("WhatsApp session restored from storage")
        return True

    def start_watchdog(self) -> None:
        if not self._watchdog or self._watchdog.done():
            self._lease_task = asyncio.create_task(self._in_company(self._lease_loop))
            self._watchdog = asyncio.create_task(self._in_company(self._watchdog_loop))
            self._outbox_task = asyncio.create_task(self._in_company(self._outbox_loop))

    async def _in_company(self, fn, *a):
        CURRENT_COMPANY.set(self.cid)  # this task's own context: every query below belongs to this company
        return await fn(*a)

    def _h(self, fn):
        async def handler(c, ev):
            CURRENT_COMPANY.set(self.cid)
            return await fn(c, ev)
        return handler

    async def _company_active(self) -> bool:
        if self.cid == DEFAULT_COMPANY:
            return True
        c = await raw_db.companies.find_one({"_id": self.cid}, {"status": 1})
        return bool(c) and c.get("status") in ("trial", "active")

    def _holds_lease(self) -> bool:
        return self._lease_at is not None and \
            asyncio.get_running_loop().time() - self._lease_at < LEASE_TTL.total_seconds() - LEASE_SAFETY

    async def _lease_loop(self) -> None:
        """Renews the lease and fences the socket: only the lease holder may keep a live connection."""
        while True:
            try:
                if await self._try_lease():
                    self._lease_at = asyncio.get_running_loop().time()
                if self.client:
                    if not self._holds_lease():
                        log.info("pod %s lost WhatsApp ownership of %s, stopping local client", POD_ID[:8], self.cid)
                        self.is_owner = False
                        await self.stop(release=False)
                    else:
                        await set_state(socket_pod=POD_ID, socket_seen_at=now_iso())
            except Exception:
                log.exception("WhatsApp lease error")
            await asyncio.sleep(LEASE_RENEW)

    async def _socket_free(self) -> bool:
        """True when no other replica may still hold a live WhatsApp socket for this device."""
        state = await db.wa_connection.find_one({"_id": "singleton"}, {"socket_pod": 1, "socket_seen_at": 1}) or {}
        pod, seen = state.get("socket_pod"), state.get("socket_seen_at")
        if not pod or pod == POD_ID or not seen:
            return True
        return datetime.fromisoformat(seen) < datetime.now(timezone.utc) - SOCKET_STALE

    async def _try_lease(self) -> bool:
        """Mongo lease: exactly one backend replica owns the WhatsApp client."""
        now = datetime.now(timezone.utc)
        try:
            doc = await db.wa_lease.find_one_and_update(
                {"_id": "owner", "$or": [{"pod": POD_ID}, {"expires_at": {"$lt": now.isoformat()}}]},
                {"$set": {"pod": POD_ID, "expires_at": (now + LEASE_TTL).isoformat()}},
                upsert=True, return_document=ReturnDocument.AFTER,
            )
        except DuplicateKeyError:
            return False
        return doc["pod"] == POD_ID

    async def release_lease(self) -> None:
        await db.wa_lease.delete_one({"_id": "owner", "pod": POD_ID})

    async def _watchdog_loop(self) -> None:
        """Owner replica: keeps the paired number connected, runs commands, heartbeat and backups."""
        last_backup = 0.0
        while True:
            try:
                owner = self._holds_lease()
                if owner and not await self._company_active():  # suspended subscriber: number stays paired but offline
                    if self.client:
                        log.info("company %s is not active, disconnecting its WhatsApp", self.cid)
                        await self.stop()
                    await asyncio.sleep(WATCHDOG_TICK * 3)
                    continue
                if not owner:
                    if self.is_owner or self.client:
                        log.info("pod %s lost WhatsApp ownership of %s, stopping local client", POD_ID[:8], self.cid)
                        self.is_owner = False
                        await self.stop(release=False)
                else:
                    if not self.is_owner:
                        self.is_owner = True
                        log.info("pod %s now owns the WhatsApp connection of %s", POD_ID[:8], self.cid)
                        if os.path.exists(self.session) and not self.client:
                            os.remove(self.session)  # always start from the latest shared backup
                    await self._run_commands()
                    await self._expire_outbox()
                    state = await db.wa_connection.find_one({"_id": "singleton"}) or {}
                    if state.get("paired") and not self.client:
                        if not await self._socket_free():
                            log.info("waiting for the previous replica to release the WhatsApp socket")
                        elif await self.restore_session():
                            await self.start()
                    elif await self._socket_dead():
                        log.warning("WhatsApp socket is down and did not recover, rebuilding the client")
                        self.connected, self._down_since = False, None
                        await self.stop(release=False)  # next tick restores the session and reconnects
                    elif self.connected:
                        await set_state(heartbeat_at=now_iso())
                        if asyncio.get_running_loop().time() - last_backup > 60:
                            await self.backup_session()
                            last_backup = asyncio.get_running_loop().time()
            except Exception:
                log.exception("WhatsApp watchdog error")
            await asyncio.sleep(WATCHDOG_TICK)

    async def _socket_dead(self) -> bool:
        """A socket that dropped (or reports disconnected) and was not brought back by the library."""
        if not self.client:
            return False
        now = asyncio.get_running_loop().time()
        if self.connected:
            try:
                alive = await self.client.is_connected
            except Exception:
                alive = False
            if alive:
                return False
            self.connected = False
            self._down_since = self._down_since or now
            await set_state(status="connecting")
        return self._down_since is not None and now - self._down_since > RECONNECT_GRACE

    def _mark_dead(self) -> None:
        """Send failed because the client is gone: stop sending and rebuild on the next watchdog tick."""
        self.connected = False
        self._down_since = float("-inf")

    async def _run_commands(self) -> None:
        while True:
            cmd = await db.wa_commands.find_one_and_update(
                {"status": "queued"}, {"$set": {"status": "done", "done_at": now_iso(), "finished_at": datetime.now(timezone.utc), "pod": POD_ID}},
                sort=[("created_at", 1)])
            if not cmd:
                return
            if cmd["cmd"] == "start":
                if self.client and not self.connected:
                    await self.stop(release=False)
                if not await self._socket_free() and (await db.wa_connection.find_one({"_id": "singleton"}) or {}).get("paired"):
                    log.info("start postponed: previous replica still holds the WhatsApp socket")
                    continue
                await self.start()
            elif cmd["cmd"] == "logout":
                await self.stop(logout=True, release=False)
            elif cmd["cmd"] == "block":
                await self._block(cmd)
            elif cmd["cmd"] == "import_contacts":
                asyncio.create_task(self._import_contacts(cmd.get("job_id")))

    async def _block(self, cmd: dict) -> None:
        from neonize.utils.enum import BlocklistAction
        ok = False
        if self.client and self.connected:
            try:
                await self.client.update_blocklist(make_jid(cmd["jid"]), BlocklistAction.BLOCK if cmd["block"] else BlocklistAction.UNBLOCK)
                ok = True
            except Exception as e:
                log.warning("blocklist update failed for %s: %s", cmd["jid"], e)
        await db.conversations.update_one({"_id": cmd.get("conversation_id")}, {"$set": {"wa_block_synced": ok}})
        await notify(cmd.get("conversation_id"))

    @staticmethod
    async def _blocked(jid: str, alt_jid: str | None, phone: str | None) -> bool:
        pk = phone_key(phone or "")
        ors = [{"customer_jid": j} for j in (jid, alt_jid) if j] + ([{"phone_key": pk}] if pk else [])
        return bool(ors) and bool(await db.conversations.find_one({"wa_blocked": True, "is_group": {"$ne": True}, "$or": ors}, {"_id": 1}))

    async def _resync_blocklist(self) -> None:
        """Blocks that could not reach WhatsApp (offline at the time) are applied once it connects."""
        async for conv in db.conversations.find({"wa_blocked": True, "wa_block_synced": {"$ne": True}, "customer_jid": {"$nin": [None, ""]}}, {"customer_jid": 1}):
            await self._block({"jid": conv["customer_jid"], "block": True, "conversation_id": conv["_id"]})

    async def _import_contacts(self, job_id: str) -> None:
        """Runs on the owner replica (the only one with a live client); progress lives in db.import_jobs."""

        await db.import_jobs.update_one({"_id": job_id}, {"$set": {"status": "running", "started_at": now_iso()}})
        try:
            for _ in range(30):  # right after a handover the socket may still be connecting
                if self.client and self.connected:
                    break
                await asyncio.sleep(1)
            else:
                raise RuntimeError("O WhatsApp não está conectado no momento. Tente novamente em instantes.")
            entries = []
            for c in await self.client.contact.get_all_contacts():
                if c.JID.Server != "s.whatsapp.net":
                    continue
                i = c.Info
                entries.append((i.FullName or i.FirstName or i.BusinessName or i.PushName or "", f"+{c.JID.User}"))
            if not entries:
                raise RuntimeError("Nenhum contato encontrado no WhatsApp")
            result = await import_entries(entries, "whatsapp")
            await db.import_jobs.update_one({"_id": job_id}, {"$set": {"status": "done", "result": result, "finished_at": now_iso()}})
        except RuntimeError as e:
            await db.import_jobs.update_one({"_id": job_id}, {"$set": {"status": "failed", "error": str(e), "finished_at": now_iso()}})
        except Exception:
            log.exception("WhatsApp contact import failed")
            await db.import_jobs.update_one({"_id": job_id}, {"$set": {"status": "failed", "error": "Falha ao ler os contatos do WhatsApp", "finished_at": now_iso()}})

    async def _expire_outbox(self) -> None:
        cutoff = (datetime.now(timezone.utc) - OUTBOX_MAX_AGE).isoformat()
        async for job in db.wa_outbox.find({"status": {"$in": ["queued", "sending"]}, "created_at": {"$lt": cutoff}}, {"message_id": 1, "conversation_id": 1, "action": 1, "status_post_id": 1}):
            await db.wa_outbox.update_one({"_id": job["_id"]}, {"$set": {"status": "failed", "finished_at": datetime.now(timezone.utc)}})
            if job.get("status_post_id"):
                await db.wa_status_posts.update_one({"_id": job["status_post_id"]}, {"$set": {"status": "failed"}})
                continue
            field = f"{job['action']}_delivery" if job.get("action") else "delivery"
            await db.messages.update_one({"_id": job["message_id"]}, {"$set": {field: "failed"}})
            await notify(job.get("conversation_id"), "delivery")

    async def _outbox_loop(self) -> None:
        while True:
            try:
                if self.is_owner and self.connected and asyncio.get_running_loop().time() >= self._send_after:
                    await self._drain_outbox()
            except Exception:
                log.exception("outbox error")
            await asyncio.sleep(1)

    async def _drain_outbox(self) -> None:
        while self.connected:
            job = await db.wa_outbox.find_one_and_update(
                {"status": "queued", "created_at": {"$lte": now_iso()}}, {"$set": {"status": "sending", "pod": POD_ID}}, sort=[("created_at", 1)])
            if not job:
                return
            sent_id = None
            if not await self._client_alive():
                await db.wa_outbox.update_one({"_id": job["_id"], "status": "sending"}, {"$set": {"status": "queued"}})
                self._mark_dead()
                return
            try:
                if datetime.fromisoformat(job["created_at"]) > datetime.now(timezone.utc) - OUTBOX_MAX_AGE:
                    await self._verify_conv_jid(job)
                    if job.get("action"):
                        sent_id = await self._edit_or_revoke(job)
                    elif job.get("contact"):
                        sent_id = await self.send_contact_card(job["jid"], job["contact"], job)
                    elif job.get("attachment"):
                        sent_id = await self._send_stored_file(job)
                    elif job.get("status_bg"):  # WhatsApp Status in text: white letters on a colored background
                        sent_id = await self._send(job["jid"], Message(extendedTextMessage=ExtendedTextMessage(
                            text=job["text"], backgroundArgb=job["status_bg"], textArgb=0xFFFFFFFF, font=1)), None)
                    else:
                        sent_id = await self.send_text(job["jid"], job["text"], job)
            except Exception as e:
                if "client is nil" in str(e) or not await self._client_alive():
                    log.warning("WhatsApp client is gone (%s); message kept in queue until it reconnects", e)
                    await db.wa_outbox.update_one({"_id": job["_id"], "status": "sending"}, {"$set": {"status": "queued"}})
                    self._mark_dead()
                    return
                log.exception("outbox send failed")
            delivery = "sent" if sent_id else "failed"
            patch = {"delivery": delivery}
            if job.get("action"):
                patch = {f"{job['action']}_delivery": delivery}
            elif sent_id and sent_id != "sent":
                patch["wa_id"] = sent_id  # lets delivery/read receipts find this message
            await db.wa_outbox.update_one({"_id": job["_id"]}, {"$set": {"status": delivery, "sent_at": now_iso(), "finished_at": datetime.now(timezone.utc)}})
            if job.get("status_post_id"):
                await db.wa_status_posts.update_one({"_id": job["status_post_id"]}, {"$set": {"status": delivery, "sent_at": now_iso()}})
                continue
            await db.messages.update_one({"_id": job["message_id"]}, {"$set": patch})
            await notify(job.get("conversation_id"), "delivery")
            await asyncio.sleep(OUTBOX_PACE)

    async def _client_alive(self) -> bool:
        try:
            return bool(self.client and await self.client.is_connected)
        except Exception:
            return False

    async def _edit_or_revoke(self, job: dict) -> str | None:
        """Edits the text of, or deletes for everyone, a message we already sent."""
        chat = make_jid(job["jid"])
        if job["action"] == "react":
            sender = (await self.client.get_me()).JID if job.get("from_me", True) else chat
            msg = await self.client.build_reaction(chat, sender, job["target_wa_id"], job["text"])
            return await self._send(job["jid"], msg, {})
        if job["action"] == "edit":
            resp = await self.client.edit_message(chat, job["target_wa_id"], _edited(job.get("media_kind"), job["text"]))
        else:
            me = await self.client.get_me()
            resp = await self.client.revoke_message(chat, me.JID, job["target_wa_id"])
        return getattr(resp, "ID", None) or "sent"

    async def _send_stored_file(self, job: dict) -> str | None:
        a = job["attachment"]
        record = await db.files.find_one({"_id": a["file_id"]})
        if not record:
            return None
        suffix = "." + a["filename"].rsplit(".", 1)[-1] if "." in a["filename"] else ""
        resp = await asyncio.to_thread(open_stream, record["storage_path"])
        with tempfile.NamedTemporaryFile(suffix=suffix) as tmp:
            try:
                await asyncio.to_thread(_write_stream, resp, tmp.name)
            finally:
                resp.close()
            if job.get("sticker"):
                msg = await self.client.build_sticker_message(Path(tmp.name).read_bytes(), passthrough=True)
                return await self._send(job["jid"], msg, job)
            if job.get("voice"):
                return await self.send_voice(job["jid"], Path(tmp.name).read_bytes(), int(job.get("seconds") or 0), job)
            return await self.send_file(job["jid"], tmp.name, a["kind"], a["filename"], a["content_type"], job.get("caption") or "", job)

    async def resolve_number(self, digits: str) -> str | None:
        """Full JID WhatsApp reports for a phone (number@s.whatsapp.net or id@lid; BR numbers may drop the 9th digit); "" if not on WhatsApp."""
        try:
            for r in await self.client.is_on_whatsapp("+" + digits):
                if r.IsIn and r.JID.User:
                    return jid_str(r.JID)
            return ""
        except Exception as e:
            log.warning("is_on_whatsapp failed for %s: %s", digits, e)
        return None

    async def _verify_conv_jid(self, job: dict) -> None:
        conv = await db.conversations.find_one({"_id": job.get("conversation_id"), "jid_unverified": True})
        if not conv:
            return
        resolved = await self.resolve_number(conv["customer_jid"].split("@", 1)[0])
        if resolved is None:
            return  # lookup failed: keep unverified and retry on the next send
        jid = resolved or conv["customer_jid"]
        other = await db.conversations.find_one({"customer_jid": jid, "_id": {"$ne": conv["_id"]}}) if jid != conv["customer_jid"] else None
        if other:  # the customer already had a chat under the real number: fold this one into it
            await db.messages.update_many({"conversation_id": conv["_id"]}, {"$set": {"conversation_id": other["_id"]}})
            await db.wa_outbox.update_many({"conversation_id": conv["_id"]}, {"$set": {"conversation_id": other["_id"], "jid": jid}})
            await retire_conversation(conv["_id"], other["_id"])
            job["conversation_id"] = other["_id"]
            await notify(conv["_id"])
        else:
            await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"jid_unverified": False, "customer_jid": jid}})
        job["jid"] = jid

    async def send_contact_card(self, jid: str, contact: dict, job: dict | None = None) -> str | None:
        if not (self.client and self.connected):
            return None
        resolved = await self.resolve_number(contact["phone"]) or ""
        phone = resolved.split("@", 1)[0] if resolved.endswith("@s.whatsapp.net") else contact["phone"]
        msg = Message(contactMessage=ContactMessage(displayName=contact["name"], vcard=gen_vcard(contact["name"], phone)))
        return await self._send(jid, msg, job)

    async def send_voice(self, jid: str, data: bytes, seconds: int, job: dict | None = None) -> str | None:
        """Ogg/Opus voice note (PTT) built by hand: neonize's send_audio needs ffprobe, which the server lacks."""
        if not (self.client and self.connected):
            return None
        up = await self.client.upload(data, MediaType.MediaAudio)
        msg = Message(audioMessage=AudioMessage(
            URL=up.url, directPath=up.DirectPath, fileEncSHA256=up.FileEncSHA256, fileLength=up.FileLength,
            fileSHA256=up.FileSHA256, mediaKey=up.MediaKey, mimetype="audio/ogg; codecs=opus",
            seconds=max(1, seconds), PTT=True))
        return await self._send(jid, msg, job)

    async def start(self) -> None:
        if self.client:
            return
        if await self._try_lease():
            self._lease_at = asyncio.get_running_loop().time()
        if not self._holds_lease():  # only the lease holder may ever open a socket
            log.info("pod %s skipped WhatsApp start of %s: not the lease holder", POD_ID[:8], self.cid)
            return
        Path(self.session).parent.mkdir(parents=True, exist_ok=True)
        c = NewAClient(self.session, uuid="zapflow" if self.cid == DEFAULT_COMPANY else f"zapflow-{self.cid}")
        h = self._h
        c.event.qr(h(self._on_qr))
        c.event(ConnectedEv)(h(self._on_connected))
        c.event(PairStatusEv)(h(self._on_paired))
        c.event(LoggedOutEv)(h(self._on_logged_out))
        c.event(DisconnectedEv)(h(self._on_disconnected))
        c.event(StreamReplacedEv)(h(self._on_disconnected))
        c.event(MessageEv)(h(self._on_message))
        c.event(CallOfferEv)(h(self._on_call))
        c.event(ReceiptEv)(h(self._on_receipt))
        self.client = c
        await set_state(status="connecting", qr_code=None, socket_pod=POD_ID, socket_seen_at=now_iso())
        await c.connect()

    async def shutdown(self) -> None:
        """Process exit: stop renewing first so the lease is not re-taken after release."""
        for t in (self._lease_task, self._watchdog, self._outbox_task):
            if t:
                t.cancel()
        await self.stop()

    async def stop(self, logout: bool = False, release: bool = True) -> None:
        if self.connected and not logout:
            try:
                await asyncio.wait_for(self.backup_session(), 15)
            except Exception as e:
                log.warning("final session backup failed: %s", e)
        c, self.client, self.connected = self.client, None, False
        if c:
            try:
                if logout:
                    await c.logout()
                await c.disconnect()
            except Exception as e:
                log.warning("disconnect error: %s", e)
            task = getattr(c, "connect_task", None)
            if task and not task.done():
                task.cancel()  # signals the Go core to stop so the worker thread can exit
                try:
                    await asyncio.wait_for(task, 5)
                except (asyncio.CancelledError, asyncio.TimeoutError, Exception):
                    pass
            # socket is down: let the next owner connect without waiting for SOCKET_STALE
            await db.wa_connection.update_one({"_id": "singleton", "socket_pod": POD_ID}, {"$set": {"socket_pod": None}})
        if logout and os.path.exists(self.session):
            os.remove(self.session)
        if logout:  # storage has no delete: overwrite the remote copy so no stale session remains
            try:
                await asyncio.to_thread(_put, await self._backup_object(), b"", "application/octet-stream")
            except Exception as e:
                log.warning("could not wipe session backup: %s", e)
        extra = {"paired": False, "phone": None, "device": None, "backup_path": None, "backup_at": None} if logout else {}
        if self.is_owner or logout:  # a replica that lost ownership must not overwrite the owner's state
            await set_state(status="disconnected", qr_code=None, **extra)
        if release and self.is_owner:
            self.is_owner = False
            await self.release_lease()

    # ---------- events ----------
    async def _on_qr(self, _c, data: bytes) -> None:
        await set_state(status="waiting_qr", qr_code=data.decode() if isinstance(data, bytes) else str(data))

    async def _on_paired(self, _c, ev: PairStatusEv) -> None:
        await set_state(phone=f"+{ev.ID.User}")

    async def _on_disconnected(self, _c, _ev) -> None:
        if self.connected:
            log.warning("WhatsApp socket disconnected, waiting for reconnect")
        self.connected = False
        self._down_since = self._down_since or asyncio.get_running_loop().time()
        await set_state(status="connecting")

    async def _on_connected(self, c, _ev) -> None:
        self.connected, self._down_since = True, None
        self._send_after = asyncio.get_running_loop().time() + OUTBOX_WARMUP
        fields = {"status": "connected", "qr_code": None, "connected_at": now_iso(), "paired": True, "heartbeat_at": now_iso()}
        try:
            me = await c.get_me()
            fields["phone"] = f"+{me.JID.User}"
            fields["device"] = me.PushName or "WhatsApp"
        except Exception:
            pass
        await set_state(**fields)
        log.info("WhatsApp connected")
        asyncio.create_task(self.backup_session(force=True))
        asyncio.create_task(self._resync_blocklist())

    async def _on_logged_out(self, _c, _ev) -> None:
        log.info("WhatsApp logged out from phone")
        asyncio.create_task(self.stop(logout=True))

    async def _group_name(self, c, chat) -> str:
        key = jid_str(chat)
        cached = self._group_names.get(key)
        if cached and cached[1] > asyncio.get_running_loop().time():
            return cached[0]
        name = ""
        try:
            info = await c.get_group_info(chat)
            name = info.GroupName.Name
        except Exception:
            log.warning("could not read WhatsApp group name for %s", key)
        name = name or "Grupo"
        self._group_names[key] = (name, asyncio.get_running_loop().time() + 600)
        return name

    @staticmethod
    def _contact_card(m: Message) -> dict | None:
        if not m.HasField("contactMessage"):
            return None
        cm = m.contactMessage
        tel = re.search(r"TEL[^:]*:([^\n]+)", cm.vcard or "")
        return {"name": cm.displayName or "Contato", "phone": tel.group(1).strip() if tel else ""}

    async def _download_media(self, c, m: Message, filename: str, mime: str) -> dict | None:
        with tempfile.NamedTemporaryFile(suffix="." + filename.rsplit(".", 1)[-1]) as tmp:
            await c.download_any(m, path=tmp.name)
            with open(tmp.name, "rb") as fh:
                return await save_file(fh, filename, mime) if os.fstat(fh.fileno()).st_size else None

    async def _read_content(self, c, m: Message) -> tuple[str, dict | None, dict | None]:
        """(text, attachment, contact card) of an incoming WhatsApp message."""
        text = m.conversation or m.extendedTextMessage.text or ""
        contact = self._contact_card(m)
        if contact:
            text = f"[Contato] {contact['name']}" + (f" · {contact['phone']}" if contact["phone"] else "")
        media = extract_media(m)
        if not media:
            return text, None, contact
        _kind, filename, mime, caption = media
        text = text or caption or ""
        try:
            att = await self._download_media(c, m, filename, mime)
            if att and m.HasField("stickerMessage"):
                att["sticker"] = True
            return text, att, contact
        except Exception:  # never lose the message itself because the media failed
            log.exception("could not store WhatsApp media %s", filename)
            return (text + "\n" if text else "") + "[Arquivo não pôde ser baixado]", None, contact

    @staticmethod
    def _quoted(m: Message) -> tuple[str | None, str | None]:
        """(wa_id, text) of the message this one replies to, if any."""
        for field in ("extendedTextMessage", "imageMessage", "videoMessage", "documentMessage", "audioMessage", "contactMessage", "stickerMessage"):
            if m.HasField(field) and getattr(m, field).HasField("contextInfo"):
                ctx = getattr(m, field).contextInfo
                if ctx.stanzaID:
                    q = ctx.quotedMessage
                    return ctx.stanzaID, q.conversation or q.extendedTextMessage.text or q.imageMessage.caption or None
        return None, None

    async def _inbound_from(self, c, ev: MessageEv, text: str, attachment: dict | None, contact: dict | None) -> Inbound:
        src, chat = ev.Info.MessageSource, ev.Info.MessageSource.Chat
        quoted_id, quoted_text = self._quoted(ev.Message)
        msg = Inbound(text=text, jid=jid_str(chat), attachment=attachment, contact=contact, wa_id=ev.Info.ID,
                      from_me=bool(src.IsFromMe), quoted_wa_id=quoted_id, quoted_text=quoted_text,
                      sender_jid=jid_str(src.Sender) if src.IsGroup and src.Sender.User else None)
        if src.IsGroup:
            sender = src.SenderAlt if src.SenderAlt.Server == "s.whatsapp.net" else src.Sender
            msg.group_name = await self._group_name(c, chat)
            msg.sender_name = ev.Info.Pushname or (f"+{sender.User}" if sender.User else "Participante")
            return msg
        alt = src.RecipientAlt if msg.from_me else src.SenderAlt
        msg.alt_jid = jid_str(alt) if alt.User and alt.Server in ("s.whatsapp.net", "lid") else None
        pn = chat if chat.Server == "s.whatsapp.net" else (alt if alt.Server == "s.whatsapp.net" else None)
        if not pn and chat.Server == "lid":
            pn = await self._pn_for_lid(c, chat)
        msg.phone = f"+{pn.User}" if pn and pn.User else ""
        msg.name = None if msg.from_me else (ev.Info.Pushname or msg.phone)
        return msg

    async def _on_message(self, c, ev: MessageEv) -> None:
        if ev.Info.MessageSource.Chat.Server in ("broadcast", "newsletter"):
            return
        try:
            if ev.Message.HasField("reactionMessage"):
                r = ev.Message.reactionMessage
                return await apply_remote_reaction(r.key.ID, r.text, ev.Info.MessageSource.IsFromMe)
            if await self._apply_protocol(ev.Message):
                return
            text, attachment, contact = await self._read_content(c, ev.Message)
            if not text and not attachment:
                return
            msg = await self._inbound_from(c, ev, text, attachment, contact)
            if not msg.from_me and not msg.is_group and await self._blocked(msg.jid, msg.alt_jid, msg.phone):
                return  # blocked customer: the message never reaches the chat
            conv_id, auto_reply = await ingest_customer_message(msg)
            if conv_id and not msg.is_group:
                asyncio.create_task(self.refresh_avatar(conv_id))
            if conv_id and auto_reply and not await self._send_auto(conv_id, msg.jid, auto_reply):
                await release_outage_claim(conv_id)
        except Exception:
            log.exception("failed to ingest WhatsApp message")

    @staticmethod
    async def _apply_protocol(m: Message) -> bool:
        """Handles edits / deletes-for-everyone; True when the event was such a control message."""
        if m.HasField("editedMessage"):
            m = m.editedMessage.message
        if not m.HasField("protocolMessage"):
            return False
        p = m.protocolMessage
        if p.type == ProtocolMessage.REVOKE:
            await apply_remote_change(p.key.ID, None)
        elif p.type == ProtocolMessage.MESSAGE_EDIT:
            e = p.editedMessage
            text = (e.conversation or e.extendedTextMessage.text or e.imageMessage.caption
                    or e.videoMessage.caption or e.documentMessage.caption)
            await apply_remote_change(p.key.ID, text)
        return True

    @staticmethod
    async def _pn_for_lid(c, lid):
        try:
            pn = await c.get_pn_from_lid(lid)
            return pn if pn and pn.User else None
        except Exception:
            return None

    async def _caller_phone(self, c, meta) -> str:
        caller, alt = getattr(meta, "from"), meta.callCreatorAlt
        pn = caller if caller.Server == "s.whatsapp.net" else (alt if alt.User and alt.Server == "s.whatsapp.net" else None)
        if not pn and caller.Server == "lid":
            pn = await self._pn_for_lid(c, caller)
        return f"+{pn.User}" if pn else ""

    async def _call_conversation(self, c, meta, caller, block: bool) -> tuple[str, dict | None]:
        """Saves the caller in Clientes and notes the call in their chat (created if new)."""
        jid, phone = jid_str(caller), await self._caller_phone(c, meta)
        await save_caller_contact(phone)
        pk = phone_key(phone)
        conv = await db.conversations.find_one({"customer_jid": jid}) or (
            await db.conversations.find_one({"phone_key": pk, "is_group": {"$ne": True}}) if pk else None)
        if conv:
            await store_system_message(conv["_id"], "Ligação recusada automaticamente." if block else "Ligação recebida.", author="system")
            return conv["_id"], conv
        conv_id, _ = await ingest_customer_message(Inbound(text="[Ligação recebida]", phone=phone, jid=jid, allow_auto_reply=False))
        if block:
            await store_system_message(conv_id, "Ligação recusada automaticamente.", author="system")
        return conv_id, None

    async def refresh_avatar(self, conv_id: str, force: bool = False) -> None:
        """Keeps the customer's WhatsApp profile photo as the chat avatar (checked at most once a day)."""
        conv = await db.conversations.find_one({"_id": conv_id}, {"customer_jid": 1, "is_group": 1, "avatar_checked_at": 1, "avatar_pic_id": 1, "avatar_file_id": 1})
        c = self.client
        if not conv or conv.get("is_group") or not conv.get("customer_jid") or not (c and self.connected):
            return
        since = (datetime.now(timezone.utc) - timedelta(hours=AVATAR_TTL_HOURS)).isoformat()
        if not force and (conv.get("avatar_checked_at") or "") > since:
            return
        await db.conversations.update_one({"_id": conv_id}, {"$set": {"avatar_checked_at": now_iso()}})
        try:
            pic = await c.get_profile_picture(make_jid(conv["customer_jid"]),
                                              GetProfilePictureParams(Preview=False, ExistingID=conv.get("avatar_pic_id") or ""))
        except Exception as e:  # no photo or hidden by the customer's privacy settings
            log.debug("no profile picture for %s: %s", conv_id, e)
            return
        if not pic.URL or pic.ID == conv.get("avatar_pic_id"):
            return
        raw = await asyncio.to_thread(lambda: requests.get(pic.URL, timeout=20).content)
        att = await save_file(raw, "foto-perfil.jpg", "image/jpeg")
        await db.conversations.update_one({"_id": conv_id}, {"$set": {
            "customer_avatar": f"/api/media/{att['file_id']}", "avatar_pic_id": pic.ID, "avatar_file_id": att["file_id"]}})
        if conv.get("avatar_file_id"):
            await db.files.update_one({"_id": conv["avatar_file_id"]}, {"$set": {"is_deleted": True}})
        await notify(conv_id, "update")

    async def _on_call(self, c, ev: CallOfferEv) -> None:
        """Every call opens/updates the customer's chat and saves the number in Clientes; rejected if blocking is on."""
        settings = await get_settings()
        block = settings["calls"].get("block")
        meta = ev.basicCallMeta
        caller = getattr(meta, "from")
        if await self._blocked(jid_str(caller), None, await self._caller_phone(c, meta)):
            try:
                await c.reject_call(caller, meta.callID)
            except Exception as e:
                log.warning("reject_call failed: %s", e)
            return
        if block:
            try:
                await c.reject_call(caller, meta.callID)
            except Exception as e:
                log.warning("reject_call failed: %s", e)
        try:
            conv_id, conv = await self._call_conversation(c, meta, caller, block)
            asyncio.create_task(self.refresh_avatar(conv_id))
        except Exception:
            log.exception("could not record incoming call")
            return
        if not block:
            return
        last = (conv or {}).get("last_call_reply_at")
        if last and datetime.fromisoformat(last) > datetime.now(timezone.utc) - CALL_REPLY_COOLDOWN:
            return
        await db.conversations.update_one({"_id": conv_id}, {"$set": {"last_call_reply_at": now_iso()}})
        await self._send_auto(conv_id, (conv or {}).get("customer_jid") or jid_str(caller), settings["calls"]["message"])

    async def _send_auto(self, conv_id: str, jid: str, text: str) -> bool:
        try:
            wa_id = await self.send_text(jid, text)
        except Exception:
            wa_id = None
        await store_system_message(conv_id, text, author="bot", delivery="sent" if wa_id else "failed",
                                   wa_id=wa_id if wa_id and wa_id != "sent" else None)
        return bool(wa_id)

    async def _on_receipt(self, c, ev: ReceiptEv) -> None:
        """Delivered / read receipts turn the ticks of messages we sent."""
        state = RECEIPT_STATES.get(ev.Type)
        if not state or not ev.MessageIDs:
            return
        try:
            lower = DELIVERY_ORDER[:DELIVERY_ORDER.index(state)]
            ids = list(ev.MessageIDs)
            convs = await db.messages.distinct("conversation_id", {"wa_id": {"$in": ids}, "delivery": {"$in": lower}})
            if convs:
                await db.messages.update_many({"wa_id": {"$in": ids}, "delivery": {"$in": lower}}, {"$set": {"delivery": state}})
                for conv_id in convs:
                    await notify(conv_id, "delivery")
        except Exception:
            log.exception("failed to apply receipt")

    # ---------- outbound ----------
    async def _context(self, job: dict | None) -> ContextInfo | None:
        """Quote (reply) and/or forwarded marks for an outgoing message, from its outbox job."""
        if not job or not (job.get("quote") or job.get("forwarded")):
            return None
        ctx = ContextInfo()
        q = job.get("quote")
        if q and q.get("wa_id") and (q.get("participant") or q.get("from_me")):
            participant = q.get("participant")
            if q.get("from_me"):
                me = await self.client.get_me()
                participant = jid_str(me.JID) if me and me.JID.User else None
            if participant:
                ctx.stanzaID, ctx.participant = q["wa_id"], participant
                ctx.quotedMessage.CopyFrom(Message(conversation=q.get("text") or "…"))
        if job.get("forwarded"):
            ctx.isForwarded, ctx.forwardingScore = True, 1
        return ctx

    async def _send(self, jid: str, msg: Message, job: dict | None) -> str:
        ctx = await self._context(job)
        if ctx is not None:
            for field in ("extendedTextMessage", "imageMessage", "videoMessage", "documentMessage", "audioMessage", "contactMessage", "stickerMessage"):
                if msg.HasField(field):
                    getattr(msg, field).contextInfo.MergeFrom(ctx)
                    break
        resp = await self.client.send_message(make_jid(jid), msg)
        return getattr(resp, "ID", None) or "sent"

    async def send_text(self, jid: str, text: str, job: dict | None = None) -> str | None:
        if not (self.client and self.connected):
            return None
        return await self._send(jid, Message(extendedTextMessage=ExtendedTextMessage(text=text)), job)

    async def _build_media(self, path: str, kind: str, filename: str, mime: str, cap: str | None) -> Message:
        c = self.client
        if kind == "image":
            return await c.build_image_message(path, caption=cap)
        if kind == "video":
            return await c.build_video_message(path, caption=cap)
        if kind == "audio":
            return await c.build_audio_message(path)
        return await c.build_document_message(path, caption=cap, filename=filename, mimetype=mime)

    async def send_file(self, jid: str, path: str, kind: str, filename: str, mime: str, caption: str,
                        job: dict | None = None) -> str | None:
        if not (self.client and self.connected):
            return None
        cap = caption or None
        try:
            msg = await self._build_media(path, kind, filename, mime, cap)
        except Exception as e:
            if kind == "document":
                raise
            log.warning("native %s send failed (%s); sending as document", kind, e)
            msg = await self._build_media(path, "document", filename, mime, cap)
        return await self._send(jid, msg, job)


bridges: dict[str, WhatsAppBridge] = {}


def bridge_for(cid: str | None = None) -> WhatsAppBridge:
    """The company's bridge on this replica, created and started on first use (the lease decides which replica connects)."""
    cid = cid or CURRENT_COMPANY.get() or DEFAULT_COMPANY
    b = bridges.get(cid)
    if not b:
        b = bridges[cid] = WhatsAppBridge(cid)
        b.start_watchdog()
    return b


bridge: WhatsAppBridge | None = None  # Empresa 1's bridge, set by start_all


async def start_all() -> None:
    """Startup + every minute: run a bridge for Empresa 1 and for each active company that has a WhatsApp state."""
    global bridge
    bridge = bridge_for(DEFAULT_COMPANY)
    while True:
        try:
            active = {c["_id"] async for c in raw_db.companies.find({"status": {"$in": ["trial", "active"]}}, {"_id": 1})}
            async for d in raw_db.wa_connection.find({"company_id": {"$in": list(active)}}, {"company_id": 1}):
                bridge_for(d["company_id"])
            async for d in raw_db.wa_commands.find({"company_id": {"$in": list(active)}, "status": "queued"}, {"company_id": 1}):
                bridge_for(d["company_id"])
        except Exception:
            log.exception("WhatsApp bridges discovery")
        await asyncio.sleep(60)


async def shutdown_all() -> None:
    for b in list(bridges.values()):
        await b._in_company(b.shutdown)  # its final session backup must go to its own company's record
