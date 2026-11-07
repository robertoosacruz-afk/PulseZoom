# Iteration 16: voice notes (record -> send) via POST /api/conversations/{id}/attachments with voice/seconds
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv, dotenv_values
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
FAKE_JID = "5500000000016@s.whatsapp.net"
CREATED_CONVS = []
# Minimal Ogg page header bytes (content does not need to decode for the API)
# Iteration 19: voice uploads are decoded/converted server-side, so use a real 2s webm/opus tone
OGG = Path("/app/memory/tone.webm").read_bytes()


def now():
    return datetime.now(timezone.utc).isoformat()


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {TOK['ADMIN_TOKEN']}"})
    yield x
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
    for cid in CREATED_CONVS:
        for m in mdb.messages.find({"conversation_id": cid}):
            if m.get("attachment"):
                mdb.files.delete_one({"_id": m["attachment"].get("file_id")})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})


def make_conv(jid=None):
    cid = "TEST_" + uuid.uuid4().hex[:10]
    doc = {"_id": cid, "customer_name": "TEST_Voice16", "customer_phone": "+55 00 00000-0016", "status": "open",
           "assigned_to": None, "assigned_to_name": None, "tags": [], "unread": 0, "last_message": "oi",
           "last_message_at": now(), "last_from": "customer", "created_at": now()}
    if jid:
        doc["customer_jid"] = jid
    mdb.conversations.insert_one(doc)
    CREATED_CONVS.append(cid)
    return cid


def post_voice(s, cid, seconds="3", voice="true", name="audio-1.ogg", ctype="audio/ogg", data=OGG):
    form = {"seconds": seconds}
    if voice is not None:
        form["voice"] = voice
    return s.post(f"{API}/conversations/{cid}/attachments", files={"file": (name, data, ctype)}, data=form)


class TestLocalVoice:
    def test_voice_local_conv(self, s):
        cid = make_conv()
        r = post_voice(s, cid)
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["attachment"]["kind"] == "audio"
        assert m["delivery"] == "local"
        assert m["attachment"]["filename"].endswith(".ogg")
        assert mdb.wa_outbox.count_documents({"conversation_id": cid}) == 0
        g = s.get(f"{API}/media/{m['attachment']['file_id']}")
        assert g.status_code == 200
        assert g.headers["content-type"].startswith("audio/ogg")
        assert g.content[:4] == b"OggS"
        assert "inline" in g.headers.get("content-disposition", "")
        # appears in conversation messages
        res = s.get(f"{API}/conversations/{cid}/messages").json()
        msgs = res if isinstance(res, list) else res.get("messages", res.get("items", []))
        assert any(x.get("id") == m["id"] for x in msgs)

    def test_requires_auth(self):
        cid = make_conv()
        r = requests.post(f"{API}/conversations/{cid}/attachments", files={"file": ("a.ogg", OGG, "audio/ogg")},
                          data={"voice": "true", "seconds": "3"})
        assert r.status_code == 401

    def test_unpaired_wa_conv_failed(self, s):
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
        cid = make_conv(FAKE_JID)
        r = post_voice(s, cid)
        assert r.status_code == 200
        assert r.json()["delivery"] == "failed"
        assert mdb.wa_outbox.count_documents({"conversation_id": cid}) == 0


class TestPairedOutbox:
    def _job(self, cid):
        return mdb.wa_outbox.find_one({"conversation_id": cid})

    def test_voice_job(self, s):
        cid = make_conv(FAKE_JID)
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r = post_voice(s, cid, seconds="3")
            job = self._job(cid)
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
            mdb.wa_outbox.delete_many({"conversation_id": cid})
        assert r.status_code == 200
        assert r.json()["delivery"] == "queued"
        assert job is not None
        assert job["voice"] is True and job["seconds"] == 2  # server-computed duration
        assert job["status"] in ("queued", "failed", "sending")
        assert job["jid"] == FAKE_JID
        assert job["attachment"]["kind"] == "audio"

    @pytest.mark.parametrize("sent,expected", [("99999", 2), ("-5", 2)])  # client seconds ignored now
    def test_seconds_clamped(self, s, sent, expected):
        cid = make_conv(FAKE_JID)
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r = post_voice(s, cid, seconds=sent)
            job = self._job(cid)
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
            mdb.wa_outbox.delete_many({"conversation_id": cid})
        assert r.status_code == 200
        assert job["seconds"] == expected

    def test_normal_file_voice_false(self, s):
        cid = make_conv(FAKE_JID)
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r = post_voice(s, cid, seconds=None, voice=None, name="TEST_doc.txt", ctype="text/plain", data=b"hello")
            job = self._job(cid)
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
            mdb.wa_outbox.delete_many({"conversation_id": cid})
        assert r.status_code == 200, r.text
        assert r.json()["attachment"]["kind"] == "document"
        assert job["voice"] is False and job["seconds"] == 0

    def test_invalid_seconds_422(self, s):
        cid = make_conv()
        r = post_voice(s, cid, seconds="abc")
        assert r.status_code == 422


# Iteration 17: voice=true with a non-audio file must not be sent as PTT
class TestVoiceNonAudio:
    def test_pdf_voice_true_forced_false(self, s):
        cid = make_conv(FAKE_JID)
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r = post_voice(s, cid, seconds="3", voice="true", name="TEST_doc.pdf", ctype="application/pdf",
                           data=b"%PDF-1.4\n%TEST\n")
            job = mdb.wa_outbox.find_one({"conversation_id": cid})
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
            mdb.wa_outbox.delete_many({"conversation_id": cid})
        # Iteration 19: voice=true now means "decode as audio" -> non-audio file is rejected
        assert r.status_code == 422, r.text
        assert job is None
