# Iteration 12: outbox expiry on owner tick, paired gate on send, TTL indexes, finished_at BSON date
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
FAKE_JID = "5500000000012@s.whatsapp.net"
CREATED_CONVS = []
CREATED_JOBS = []
CREATED_CMDS = []


def now():
    return datetime.now(timezone.utc)


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.cookies.set("session_token", QA_TOKEN)
    yield x
    for jid in CREATED_JOBS:
        mdb.wa_outbox.delete_one({"_id": jid})
    for cid in CREATED_CMDS:
        mdb.wa_commands.delete_one({"_id": cid})
    for cid in CREATED_CONVS:
        for m in mdb.messages.find({"conversation_id": cid}):
            if m.get("attachment"):
                mdb.files.delete_one({"_id": m["attachment"].get("file_id")})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})


def make_conv(jid=None):
    cid = "TEST_" + uuid.uuid4().hex[:10]
    doc = {"_id": cid, "customer_name": "TEST_It12", "customer_phone": "+55 00 00000-0012", "status": "open",
           "assigned_to": None, "assigned_to_name": None, "tags": [], "unread": 0, "last_message": "oi",
           "last_message_at": now().isoformat(), "last_from": "customer", "created_at": now().isoformat()}
    if jid:
        doc["customer_jid"] = jid
    mdb.conversations.insert_one(doc)
    CREATED_CONVS.append(cid)
    return cid


def outbox_count(cid):
    return mdb.wa_outbox.count_documents({"conversation_id": cid})


# --- TTL indexes ---
class TestTTL:
    @pytest.mark.parametrize("col", ["wa_outbox", "wa_commands"])
    def test_ttl_index(self, col):
        idx = mdb[col].index_information()["finished_ttl"]
        assert idx["key"] == [("finished_at", 1)]
        assert idx["expireAfterSeconds"] == 604800


# --- stale jobs expired by owner tick ---
class TestExpireOutbox:
    def test_stale_jobs_marked_failed(self, s):
        cid = make_conv(FAKE_JID)
        old = (now() - timedelta(minutes=15)).isoformat()
        fresh = (now() - timedelta(minutes=2)).isoformat()
        jobs = {}
        for label, status, created in [("sending_old", "sending", old), ("queued_old", "queued", old),
                                       ("sending_fresh", "sending", fresh)]:
            mid = "TEST_m_" + uuid.uuid4().hex[:8]
            mdb.messages.insert_one({"_id": mid, "conversation_id": cid, "author": "attendant", "text": label,
                                     "attachment": None, "delivery": "queued", "created_at": created})
            jid = "TEST_job_" + uuid.uuid4().hex[:8]
            mdb.wa_outbox.insert_one({"_id": jid, "conversation_id": cid, "message_id": mid, "jid": FAKE_JID,
                                      "text": label, "status": status, "created_at": created})
            CREATED_JOBS.append(jid)
            jobs[label] = (jid, mid)
        deadline = time.time() + 30
        while time.time() < deadline:
            if all(mdb.wa_outbox.find_one({"_id": jobs[k][0]})["status"] == "failed" for k in ("sending_old", "queued_old")):
                break
            time.sleep(1)
        for k in ("sending_old", "queued_old"):
            job = mdb.wa_outbox.find_one({"_id": jobs[k][0]})
            assert job["status"] == "failed", k
            assert isinstance(job["finished_at"], datetime), k
            assert mdb.messages.find_one({"_id": jobs[k][1]})["delivery"] == "failed", k
        # fresh 'sending' job (<10 min) must be untouched
        fj = mdb.wa_outbox.find_one({"_id": jobs["sending_fresh"][0]})
        assert fj["status"] == "sending" and "finished_at" not in fj
        assert mdb.messages.find_one({"_id": jobs["sending_fresh"][1]})["delivery"] == "queued"
        # API reflects failed delivery
        msgs = {m["text"]: m for m in s.get(f"{API}/conversations/{cid}/messages").json()}
        assert msgs["sending_old"]["delivery"] == "failed"


# --- command finished_at ---
class TestCommandFinished:
    def test_unknown_command_gets_finished_at(self):
        cmd_id = "TEST_cmd_" + uuid.uuid4().hex[:8]
        mdb.wa_commands.insert_one({"_id": cmd_id, "cmd": "TEST_noop", "status": "queued", "created_at": now().isoformat()})
        CREATED_CMDS.append(cmd_id)
        deadline = time.time() + 30
        while time.time() < deadline and mdb.wa_commands.find_one({"_id": cmd_id})["status"] == "queued":
            time.sleep(1)
        c = mdb.wa_commands.find_one({"_id": cmd_id})
        assert c["status"] == "done"
        assert isinstance(c["finished_at"], datetime)


# --- paired gate ---
class TestPairedGate:
    def test_unpaired_text_failed_no_job(self, s):
        assert mdb.wa_connection.find_one({"_id": "singleton"})["paired"] is False
        cid = make_conv(FAKE_JID)
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_unpaired", "kind": "message"})
        assert r.status_code == 200, r.text
        assert r.json()["delivery"] == "failed"
        assert outbox_count(cid) == 0

    def test_unpaired_attachment_failed_no_job(self, s):
        cid = make_conv(FAKE_JID)
        r = s.post(f"{API}/conversations/{cid}/attachments",
                   files={"file": ("TEST_a.txt", io.BytesIO(b"hello"), "text/plain")}, data={"caption": "TEST_cap"})
        assert r.status_code == 200, r.text
        assert r.json()["delivery"] == "failed"
        assert outbox_count(cid) == 0

    def test_no_jid_local(self, s):
        cid = make_conv(None)
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_local", "kind": "message"})
        assert r.json()["delivery"] == "local"
        r = s.post(f"{API}/conversations/{cid}/attachments",
                   files={"file": ("TEST_b.txt", io.BytesIO(b"hi"), "text/plain")}, data={"caption": ""})
        assert r.json()["delivery"] == "local"
        assert outbox_count(cid) == 0

    def test_paired_queued_and_job(self, s):
        cid = make_conv(FAKE_JID)
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r1 = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_paired", "kind": "message"})
            r2 = s.post(f"{API}/conversations/{cid}/attachments",
                        files={"file": ("TEST_c.txt", io.BytesIO(b"x"), "text/plain")}, data={"caption": "c"})
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
            jobs = list(mdb.wa_outbox.find({"conversation_id": cid}))
            mdb.wa_outbox.delete_many({"conversation_id": cid})
        assert r1.json()["delivery"] == "queued"
        assert r2.json()["delivery"] == "queued"
        assert len(jobs) == 2
        assert {bool(j.get("attachment")) for j in jobs} == {True, False}
        assert all(j["jid"] == FAKE_JID for j in jobs)
        assert mdb.wa_connection.find_one({"_id": "singleton"})["paired"] is False
