# Iteration 15: WhatsApp signature (*Name | PulseZoom:*), resolved exclusion from "Todos status",
# Meus sub-filters, SSE /api/events short-lived streams with ?since= replay
import json
import os
import time
import uuid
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
# tokens produced by `python /app/scripts/seed_test_session.py` (saved to /tmp/qa_tokens.env)
TOK = dotenv_values("/tmp/qa_tokens.env")
CREATED_CONVS = []


def sess(token):
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {token}"})
    return x


@pytest.fixture(scope="module")
def admin():
    x = sess(TOK["ADMIN_TOKEN"])
    me = x.get(f"{API}/auth/me")
    if me.status_code != 200:
        pytest.skip("admin token invalid")
    x.me = me.json()
    orig = mdb.users.find_one({"_id": x.me["id"]}, {"signature_name": 1}) or {}
    yield x
    # restore signature
    if orig.get("signature_name") is None:
        mdb.users.update_one({"_id": x.me["id"]}, {"$unset": {"signature_name": ""}})
    else:
        mdb.users.update_one({"_id": x.me["id"]}, {"$set": {"signature_name": orig["signature_name"]}})
    for cid in CREATED_CONVS:
        mdb.conversations.delete_one({"_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})


@pytest.fixture(scope="module")
def member():
    x = sess(TOK["MEMBER_TOKEN"])
    me = x.get(f"{API}/auth/me")
    if me.status_code != 200:
        pytest.skip("member token invalid")
    x.me = me.json()
    orig = mdb.users.find_one({"_id": x.me["id"]}, {"signature_name": 1, "name": 1}) or {}
    yield x
    if orig.get("signature_name") is None:
        mdb.users.update_one({"_id": x.me["id"]}, {"$unset": {"signature_name": ""}})
    else:
        mdb.users.update_one({"_id": x.me["id"]}, {"$set": {"signature_name": orig["signature_name"]}})
    mdb.users.update_one({"_id": x.me["id"]}, {"$set": {"name": orig.get("name")}})


def new_conv(s, text="oi teste"):
    phone = "55119" + str(uuid.uuid4().int)[:8]
    r = s.post(f"{API}/conversations/simulate", json={"customer_name": f"TEST_Sig{phone[-4:]}", "customer_phone": phone, "text": text})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    return cid


# ---- signature ----
class TestSignature:
    def test_me_default_first_name(self, admin):
        mdb.users.update_one({"_id": admin.me["id"]}, {"$unset": {"signature_name": ""}})
        me = admin.get(f"{API}/auth/me").json()
        first = (me.get("name") or me["email"].split("@")[0]).split()[0]
        assert me["signature_name"] == first

    def test_put_signature_trims(self, admin):
        r = admin.put(f"{API}/me/signature", json={"signature_name": "   TEST   Rob  "})
        assert r.status_code == 200, r.text
        assert r.json()["signature_name"] == "TEST Rob"
        assert admin.get(f"{API}/auth/me").json()["signature_name"] == "TEST Rob"

    def test_put_signature_empty_resets(self, admin):
        r = admin.put(f"{API}/me/signature", json={"signature_name": "  "})
        assert r.status_code == 200
        first = (r.json().get("name") or r.json()["email"].split("@")[0]).split()[0]
        assert r.json()["signature_name"] == first

    def test_put_signature_too_long(self, admin):
        r = admin.put(f"{API}/me/signature", json={"signature_name": "x" * 41})
        assert r.status_code == 422

    def test_admin_edits_member_signature(self, admin, member):
        name = member.me.get("name") or "QA Member"
        r = admin.put(f"{API}/admin/users/{member.me['id']}", json={"name": name, "signature_name": "TEST_Mem"})
        assert r.status_code == 200, r.text
        assert r.json()["signature_name"] == "TEST_Mem"
        assert member.get(f"{API}/auth/me").json()["signature_name"] == "TEST_Mem"
        # reset via empty
        r = admin.put(f"{API}/admin/users/{member.me['id']}", json={"name": name, "signature_name": ""})
        assert r.json()["signature_name"] == name.split()[0]

    def test_member_cannot_edit_others(self, admin, member):
        r = member.put(f"{API}/admin/users/{admin.me['id']}", json={"name": "Hack", "signature_name": "X"})
        assert r.status_code == 403

    def test_signed_helper(self):
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from server import signed
        assert signed({"name": "Roberto Cruz"}, "Olá") == "*Roberto | PulseZoom:*\nOlá"
        assert signed({"name": "Roberto Cruz", "signature_name": "Beto"}, "x") == "*Beto | PulseZoom:*\nx"
        assert signed({"name": "Roberto"}, "") == "*Roberto | PulseZoom:*"

    def test_outbox_prefix_and_stored_text_clean(self, admin):
        admin.put(f"{API}/me/signature", json={"signature_name": "TESTSig"})
        cid = "TEST_wa_" + uuid.uuid4().hex[:8]
        CREATED_CONVS.append(cid)
        mdb.conversations.insert_one({"_id": cid, "customer_name": "TEST_WA", "customer_phone": "+55 11 90000-0000",
                                      "customer_jid": "5511900000000@s.whatsapp.net", "status": "open", "unread": 0,
                                      "tags": [], "assigned_to": None, "last_message_at": "2000-01-01T00:00:00+00:00"})
        orig = mdb.wa_connection.find_one({"_id": "singleton"}, {"paired": 1}) or {}
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            r = admin.post(f"{API}/conversations/{cid}/messages", json={"text": "Olá cliente", "kind": "message"})
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": bool(orig.get("paired"))}})
        assert r.status_code == 200, r.text
        msg = r.json()
        assert msg["delivery"] == "queued"
        assert msg["text"] == "Olá cliente"
        job = mdb.wa_outbox.find_one({"message_id": msg["id"]})
        assert job is not None
        assert job["text"] == "*TESTSig | PulseZoom:*\nOlá cliente"
        stored = mdb.messages.find_one({"_id": msg["id"]})
        assert stored["text"] == "Olá cliente"
        assert mdb.wa_connection.find_one({"_id": "singleton"})["paired"] is False


# ---- resolved exclusion & Meus filters ----
class TestConversationFilters:
    def test_resolved_excluded_from_all(self, admin):
        cid = new_conv(admin, "TEST_resolvedterm xyz")
        assert admin.post(f"{API}/conversations/{cid}/status", json={"status": "resolved"}).status_code == 200
        for params in ({}, {"status": "all"}):
            lst = admin.get(f"{API}/conversations", params=params).json()
            assert all(c["status"] != "resolved" for c in lst)
            assert cid not in [c["id"] for c in lst]
        res = admin.get(f"{API}/conversations", params={"status": "resolved"}).json()
        assert cid in [c["id"] for c in res]
        assert all(c["status"] == "resolved" for c in res)
        srch = admin.get(f"{API}/conversations", params={"status": "all", "search": "TEST_resolvedterm"}).json()
        assert cid in [c["id"] for c in srch]

    def test_meus_subfilters(self, admin):
        uid = admin.me["id"]
        ids = {}
        for st in ["open", "in_progress", "pending", "resolved"]:
            cid = new_conv(admin, f"TEST_meus {st}")
            admin.post(f"{API}/conversations/{cid}/assign", json={"user_id": uid})
            body = {"status": st, **({"note": "TEST pendente"} if st == "pending" else {})}
            assert admin.post(f"{API}/conversations/{cid}/status", json=body).status_code == 200
            ids[st] = cid
        for st, cid in ids.items():
            lst = admin.get(f"{API}/conversations", params={"assigned": "me", "status": st}).json()
            assert cid in [c["id"] for c in lst], st
            assert all(c["assigned_to"] == uid and c["status"] == st for c in lst)
        allme = admin.get(f"{API}/conversations", params={"assigned": "me", "status": "all"}).json()
        got = [c["id"] for c in allme]
        assert ids["open"] in got and ids["in_progress"] in got and ids["pending"] in got
        assert ids["resolved"] not in got


# ---- SSE ----
def read_sse(token, since=None, max_s=12, stop_after=None):
    url = f"{API}/events" + (f"?since={since}" if since else "")
    evs, t0 = [], time.time()
    with requests.get(url, headers={"Authorization": f"Bearer {token}"}, stream=True, timeout=20) as r:
        assert r.status_code == 200
        for line in r.iter_lines(decode_unicode=True):
            if line and line.startswith("data: "):
                evs.append(json.loads(line[6:]))
                if stop_after and stop_after(evs):
                    break
            if time.time() - t0 > max_s:
                break
    return evs, time.time() - t0


class TestSSE:
    def test_events_unauth(self):
        r = requests.get(f"{API}/events", timeout=10)
        assert r.status_code in (401, 403)

    def test_hello_and_stream_ends(self):
        evs, dur = read_sse(TOK["ADMIN_TOKEN"], max_s=20)
        assert evs[0]["kind"] == "hello" and isinstance(evs[0]["ts"], float)
        assert dur < 15, f"stream lasted {dur}s"

    def test_since_replays_missed(self, admin):
        cid = new_conv(admin)
        since = time.time() - 30
        admin.post(f"{API}/conversations/simulate", json={"conversation_id": cid, "text": "TEST replay"})
        time.sleep(1)
        evs, _ = read_sse(TOK["ADMIN_TOKEN"], since=since, max_s=3,
                          stop_after=lambda e: any(x.get("conv_id") == cid for x in e))
        assert evs[0]["kind"] == "hello"
        assert any(x.get("conv_id") == cid for x in evs)
