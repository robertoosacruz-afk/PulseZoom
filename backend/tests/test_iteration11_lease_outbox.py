# Iteration 11: DB-computed WhatsApp status, outbound queue (wa_outbox), pending+resolved, team admins first
import io
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
QA_TOKEN = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->",
                     Path("/app/memory/test_credentials.md").read_text(), re.S).group(1).strip()
FAKE_JID = "5500000000001@s.whatsapp.net"
CREATED_CONVS = []


def iso(dt):
    return dt.isoformat()


def now():
    return datetime.now(timezone.utc)


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.cookies.set("session_token", QA_TOKEN)
    yield x
    for cid in CREATED_CONVS:
        for m in mdb.messages.find({"conversation_id": cid}):
            if m.get("attachment"):
                mdb.files.delete_one({"_id": m["attachment"].get("file_id")})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})


def make_conv(jid=None, status="open", last_from="customer", name="TEST_Outbox"):
    cid = "TEST_" + uuid.uuid4().hex[:10]
    doc = {"_id": cid, "customer_name": name, "customer_phone": "+55 00 00000-0001", "status": status,
           "assigned_to": None, "assigned_to_name": None, "tags": [], "unread": 0, "last_message": "oi",
           "last_message_at": iso(now()), "last_from": last_from, "created_at": iso(now())}
    if jid:
        doc["customer_jid"] = jid
    mdb.conversations.insert_one(doc)
    CREATED_CONVS.append(cid)
    return cid


# --- WhatsApp status computed from DB only ---
class TestConnectionStatus:
    @pytest.fixture(autouse=True)
    def restore(self):
        orig = mdb.wa_connection.find_one({"_id": "singleton"})
        yield
        mdb.wa_connection.replace_one({"_id": "singleton"}, orig, upsert=True)
        assert mdb.wa_connection.find_one({"_id": "singleton"})["paired"] is False

    def _set(self, **f):
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": f})

    def test_paired_fresh_heartbeat_connected(self, s):
        self._set(paired=True, status="connected", heartbeat_at=iso(now()), qr_code="QRDATA", updated_at=iso(now()))
        d = s.get(f"{API}/whatsapp/connection").json()
        assert d["status"] == "connected" and d["qr_image"] is None
        assert "qr_code" not in d and "backup_path" not in d and "install_id" not in d

    def test_paired_stale_heartbeat_reconnecting(self, s):
        self._set(paired=True, status="connected", heartbeat_at=iso(now() - timedelta(seconds=120)), qr_code="QRDATA")
        d = s.get(f"{API}/whatsapp/connection").json()
        assert d["status"] == "reconnecting" and d["qr_image"] is None

    def test_paired_missing_heartbeat_reconnecting(self, s):
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$unset": {"heartbeat_at": ""}})
        self._set(paired=True, status="waiting_qr", qr_code="QRDATA")
        d = s.get(f"{API}/whatsapp/connection").json()
        assert d["status"] == "reconnecting" and d["qr_image"] is None

    @pytest.mark.parametrize("st", ["waiting_qr", "connecting"])
    def test_unpaired_stale_shows_disconnected(self, s, st):
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False, "status": st, "qr_code": "QRDATA",
                                                                    "updated_at": iso(now() - timedelta(minutes=3))}})
        d = s.get(f"{API}/whatsapp/connection").json()
        assert d["status"] == "disconnected" and d["qr_image"] is None

    def test_unpaired_fresh_qr_still_shown(self, s):
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False, "status": "waiting_qr", "qr_code": "QRDATA",
                                                                    "updated_at": iso(now())}})
        d = s.get(f"{API}/whatsapp/connection").json()
        assert d["status"] == "waiting_qr" and d["qr_image"].startswith("data:image/png")


# --- Outbound queue ---
class TestOutbox:
    @pytest.mark.skip(reason='superseded by iteration12: sends fail fast when WhatsApp is not paired')
    def test_text_with_jid_queued(self, s):
        cid = make_conv(FAKE_JID)
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ fila", "kind": "message"})
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["delivery"] == "queued"
        job = mdb.wa_outbox.find_one({"message_id": m["id"]})
        assert job and job["status"] == "queued" and job["jid"] == FAKE_JID and job["text"] == "TEST_ fila"
        assert job["conversation_id"] == cid and "attachment" not in job

    @pytest.mark.skip(reason='superseded by iteration12: sends fail fast when WhatsApp is not paired')
    def test_attachment_with_jid_queued(self, s):
        cid = make_conv(FAKE_JID)
        r = s.post(f"{API}/conversations/{cid}/attachments", data={"caption": "TEST_ cap"},
                   files={"file": ("TEST_doc.txt", io.BytesIO(b"hello"), "text/plain")})
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["delivery"] == "queued" and m["attachment"]["file_id"]
        job = mdb.wa_outbox.find_one({"message_id": m["id"]})
        assert job and job["status"] == "queued" and job["attachment"]["file_id"] == m["attachment"]["file_id"]
        assert job["caption"] == "TEST_ cap"

    def test_no_jid_local_no_job(self, s):
        cid = make_conv(None)
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ local", "kind": "message"})
        assert r.json()["delivery"] == "local"
        r2 = s.post(f"{API}/conversations/{cid}/attachments", data={"caption": ""},
                    files={"file": ("TEST_a.txt", io.BytesIO(b"x"), "text/plain")})
        assert r2.json()["delivery"] == "local"
        assert mdb.wa_outbox.count_documents({"conversation_id": cid}) == 0

    def test_note_no_job(self, s):
        cid = make_conv(FAKE_JID)
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ nota", "kind": "note"})
        assert r.status_code == 200
        assert mdb.wa_outbox.count_documents({"conversation_id": cid}) == 0

    @pytest.mark.skip(reason='superseded by iteration12: sends fail fast when WhatsApp is not paired')
    def test_old_job_expired_by_owner(self, s):
        cid = make_conv(FAKE_JID)
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ velho", "kind": "message"})
        mid = r.json()["id"]
        mdb.wa_outbox.update_one({"message_id": mid}, {"$set": {"created_at": iso(now() - timedelta(minutes=11))}})
        fresh = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ novo", "kind": "message"}).json()["id"]
        for _ in range(30):
            if mdb.wa_outbox.find_one({"message_id": mid})["status"] == "failed":
                break
            time.sleep(1)
        assert mdb.wa_outbox.find_one({"message_id": mid})["status"] == "failed"
        msgs = {m["id"]: m for m in s.get(f"{API}/conversations/{cid}/messages").json()}
        assert msgs[mid]["delivery"] == "failed"
        assert msgs[fresh]["delivery"] == "queued"
        assert mdb.wa_outbox.find_one({"message_id": fresh})["status"] == "queued"


# --- Pendências ---
class TestPendingResolved:
    def test_pending_resolved_excluded(self, s):
        cid = make_conv(None, status="resolved", last_from="customer", name="TEST_PendRes")
        d = s.get(f"{API}/conversations", params={"assigned": "pending", "status": "resolved"}).json()
        assert all(c["status"] != "resolved" for c in d)
        assert cid not in {c["id"] for c in d}

    def test_pending_open_and_in_progress(self, s):
        o = make_conv(None, status="open", name="TEST_PendO")
        p = make_conv(None, status="in_progress", name="TEST_PendP")
        a = make_conv(None, status="open", last_from="attendant", name="TEST_PendA")
        do = {c["id"]: c for c in s.get(f"{API}/conversations", params={"assigned": "pending", "status": "open"}).json()}
        dp = {c["id"]: c for c in s.get(f"{API}/conversations", params={"assigned": "pending", "status": "in_progress"}).json()}
        assert o in do and p not in do and a not in do and all(c["status"] == "open" for c in do.values())
        assert p in dp and o not in dp and all(c["status"] == "in_progress" for c in dp.values())


# --- Equipe ---
class TestTeam:
    def test_team_includes_admins(self, s):
        # ordering (admins first) is done client-side in Team.jsx; API only must include admins
        t = s.get(f"{API}/team").json()
        assert any(u["email"] == "qa@zapflow.test" and u["role"] == "admin" for u in t)
        assert all(u.get("status") not in ("pending", "blocked") for u in t)
