# Iteration 10: Pendências filter (last_from), paired WhatsApp status (no QR), team includes admins
import os
import re
import time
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
CREATED_CONVS = []


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.cookies.set("session_token", QA_TOKEN)
    yield x
    for cid in CREATED_CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})


def ids(resp):
    assert resp.status_code == 200, resp.text
    return {c["id"]: c for c in resp.json()}


def new_conv(s, name="TEST_Pend"):
    r = s.post(f"{API}/conversations/simulate", json={"customer_name": name, "customer_phone": "+55 11 90000-0001", "text": "Olá, preciso de ajuda"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    return cid


# --- Pendências ---
class TestPending:
    def test_backfill_all_have_last_from(self):
        assert mdb.conversations.count_documents({"last_from": {"$exists": False}}) == 0

    def test_pending_lists_only_customer_nonresolved(self, s):
        data = s.get(f"{API}/conversations", params={"assigned": "pending"}).json()
        assert all(c["last_from"] == "customer" and c["status"] != "resolved" for c in data)

    def test_full_lifecycle(self, s):
        cid = new_conv(s)
        assert ids(s.get(f"{API}/conversations", params={"assigned": "pending"}))[cid]["last_from"] == "customer"
        # attendant reply removes
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ resposta", "kind": "message"})
        assert r.status_code == 200
        assert cid not in ids(s.get(f"{API}/conversations", params={"assigned": "pending"}))
        assert mdb.conversations.find_one({"_id": cid})["last_from"] == "attendant"
        # internal note does NOT put it back nor clear
        s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST_ nota", "kind": "note"})
        assert cid not in ids(s.get(f"{API}/conversations", params={"assigned": "pending"}))
        # new customer message puts it back
        r = s.post(f"{API}/conversations/simulate", json={"conversation_id": cid, "text": "TEST_ mais uma"})
        assert r.status_code == 200
        assert cid in ids(s.get(f"{API}/conversations", params={"assigned": "pending"}))
        # resolved never appears
        assert s.post(f"{API}/conversations/{cid}/status", json={"status": "resolved"}).status_code == 200
        assert cid not in ids(s.get(f"{API}/conversations", params={"assigned": "pending"}))
        # combined with status filter
        s.post(f"{API}/conversations/simulate", json={"conversation_id": cid, "text": "TEST_ reabrir"})
        conv = mdb.conversations.find_one({"_id": cid})
        assert conv["status"] == "open"
        st = conv["status"]
        assert cid in ids(s.get(f"{API}/conversations", params={"assigned": "pending", "status": st}))
        other = "in_progress" if st == "open" else "open"
        assert cid not in ids(s.get(f"{API}/conversations", params={"assigned": "pending", "status": other}))

    def test_pending_with_status_resolved(self, s):
        # resolved filter + pending: spec says resolved never appear
        data = s.get(f"{API}/conversations", params={"assigned": "pending", "status": "resolved"}).json()
        assert all(c["status"] != "resolved" for c in data), f"resolved returned in pending: {[c['id'] for c in data]}"

    def test_bot_auto_reply_keeps_pending(self, s):
        cid = new_conv(s, "TEST_Bot")
        # insert bot message the same way store_system_message does
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        mdb.messages.insert_one({"_id": f"TEST_bot_{cid}", "conversation_id": cid, "author": "bot", "text": "auto",
                                 "created_at": datetime.now(timezone.utc).isoformat()})
        assert mdb.conversations.find_one({"_id": cid})["last_from"] == "customer"
        assert cid in ids(s.get(f"{API}/conversations", params={"assigned": "pending"}))

    def test_other_tabs_unaffected(self, s):
        for a in ["all", "me", "unassigned"]:
            assert s.get(f"{API}/conversations", params={"assigned": a}).status_code == 200


# --- WhatsApp paired status ---
class TestWaPaired:
    def test_paired_connected_then_reconnecting(self, s):
        orig = mdb.wa_connection.find_one({"_id": "singleton"})
        try:
            now = datetime.now(timezone.utc)
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True, "status": "connected", "heartbeat_at": now.isoformat(), "qr_code": "TESTQR"}})
            d = s.get(f"{API}/whatsapp/connection").json()
            assert d["status"] == "connected" and d["qr_image"] is None, d
            stale = (now - timedelta(minutes=10)).isoformat()
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"heartbeat_at": stale}})
            d = s.get(f"{API}/whatsapp/connection").json()
            assert d["status"] == "reconnecting" and d["qr_image"] is None, d
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"status": "waiting_qr"}, "$unset": {"heartbeat_at": ""}})
            d = s.get(f"{API}/whatsapp/connection").json()
            assert d["status"] == "reconnecting" and d["qr_image"] is None, d
        finally:
            mdb.wa_connection.replace_one({"_id": "singleton"}, orig)
        d = s.get(f"{API}/whatsapp/connection").json()
        assert d["status"] == orig["status"]

    def test_unpaired_qr_flow_unchanged(self, s):
        orig = mdb.wa_connection.find_one({"_id": "singleton"})
        try:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"status": "waiting_qr", "qr_code": "TESTQR"}})
            d = s.get(f"{API}/whatsapp/connection").json()
            assert d["status"] == "waiting_qr" and d["qr_image"].startswith("data:image/png")
        finally:
            mdb.wa_connection.replace_one({"_id": "singleton"}, orig)


# --- Team includes admins ---
class TestTeam:
    def test_team_includes_admins_excludes_others(self, s):
        tid = "TEST_pend_team"
        mdb.users.insert_one({"_id": tid, "email": "test_pend_team@x.test", "role": "member", "status": "pending"})
        mdb.users.insert_one({"_id": tid + "b", "email": "test_blk_team@x.test", "role": "member", "status": "blocked"})
        mdb.users.insert_one({"_id": tid + "i", "email": "test_inv_team@x.test", "role": "admin", "status": "approved", "invited": True})
        try:
            r = s.get(f"{API}/team")
            assert r.status_code == 200
            emails = {u["email"]: u for u in r.json()}
            assert emails["qa@zapflow.test"]["role"] == "admin"
            assert emails["robertoosacruz@gmail.com"]["role"] == "admin"
            assert "roberto1706@gmail.com" in emails
            for e in ["test_pend_team@x.test", "test_blk_team@x.test", "test_inv_team@x.test"]:
                assert e not in emails
        finally:
            mdb.users.delete_many({"_id": {"$in": [tid, tid + "b", tid + "i"]}})
