# Iteration 24: APK upload, quoted replies (reply_to_id) and message forwarding (/api/messages/{id}/forward)
import io
import os
import random
import uuid
from pathlib import Path

import pytest
import requests
from dotenv import dotenv_values, load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
CONVS, PKS = [], []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def rnd_phone():
    return f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"


def sim(name, text="oi cliente"):
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": text, "customer_name": name, "customer_phone": rnd_phone()})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    return cid


def msgs(cid):
    r = requests.get(f"{API}/conversations/{cid}/messages", headers=h())
    assert r.status_code == 200
    return r.json()


def customer_msg(cid):
    return [m for m in msgs(cid) if m["author"] == "customer"][-1]


def send_text(cid, text, **kw):
    return requests.post(f"{API}/conversations/{cid}/messages", headers=h(), json={"text": text, **kw})


def upload(cid, name, data, ctype, **form):
    return requests.post(f"{API}/conversations/{cid}/attachments", headers=h(),
                         files={"file": (name, io.BytesIO(data), ctype)}, data=form)


def forward(mid, conversation_ids=(), phones=(), role="ADMIN"):
    return requests.post(f"{API}/messages/{mid}/forward", headers=h(role),
                         json={"conversation_ids": list(conversation_ids), "phones": list(phones)})


def track_phone_conv(cid):
    if cid not in CONVS:
        CONVS.append(cid)


@pytest.fixture(scope="module")
def convs():
    return sim("TEST_It24 Src"), sim("TEST_It24 T1"), sim("TEST_It24 T2")


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        if pk:
            mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}})


# --- APK upload ---
class TestApk:
    def test_apk_upload_is_document(self, convs):
        src = convs[0]
        data = b"PK\x03\x04" + os.urandom(2048)
        r = upload(src, "TEST_app.apk", data, "application/vnd.android.package-archive")
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["attachment"]["kind"] == "document"
        assert m["attachment"]["filename"] == "TEST_app.apk"
        assert m["delivery"] == "local"
        assert any(x["id"] == m["id"] for x in msgs(src))
        url = m["attachment"].get("url")
        if url:
            g = requests.get(f"{BASE_URL}{url}" if url.startswith("/") else url, headers=h())
            assert g.status_code == 200
            assert len(g.content) == len(data)


# --- Reply (quoted) ---
class TestReply:
    def test_reply_text_persists_quote(self, convs):
        src = convs[0]
        q = customer_msg(src)
        r = send_text(src, "TEST_resposta", reply_to_id=q["id"])
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["reply_to"]["id"] == q["id"]
        assert m["reply_to"]["text"] == q["text"]
        assert m["reply_to"]["author"] == "customer"
        assert m["reply_to"]["author_name"] == q["author_name"]
        stored = [x for x in msgs(src) if x["id"] == m["id"]][0]
        assert stored["reply_to"]["id"] == q["id"]
        assert stored["text"] == "TEST_resposta"

    def test_reply_to_own_message(self, convs):
        src = convs[0]
        mine = send_text(src, "TEST_minha").json()
        r = send_text(src, "TEST_resposta2", reply_to_id=mine["id"])
        assert r.status_code == 200
        assert r.json()["reply_to"]["author"] == "attendant"

    def test_reply_cross_conversation_404(self, convs):
        q = customer_msg(convs[1])
        r = send_text(convs[0], "TEST_x", reply_to_id=q["id"])
        assert r.status_code == 404

    def test_reply_unknown_id_404(self, convs):
        r = send_text(convs[0], "TEST_x", reply_to_id=uuid.uuid4().hex)
        assert r.status_code == 404

    def test_note_ignores_reply(self, convs):
        q = customer_msg(convs[0])
        r = send_text(convs[0], "TEST_nota", kind="note", reply_to_id=q["id"])
        assert r.status_code == 200
        assert r.json()["author"] == "note"
        assert not r.json().get("reply_to")

    def test_reply_with_attachment(self, convs):
        src = convs[0]
        q = customer_msg(src)
        r = upload(src, "TEST_doc.txt", b"hello", "text/plain", caption="TEST_cap", reply_to_id=q["id"])
        assert r.status_code == 200, r.text
        assert r.json()["reply_to"]["id"] == q["id"]
        assert r.json()["text"] == "TEST_cap"

    def test_reply_attachment_cross_conv_404(self, convs):
        q = customer_msg(convs[1])
        r = upload(convs[0], "TEST_doc.txt", b"hello", "text/plain", reply_to_id=q["id"])
        assert r.status_code == 404


# --- Forward ---
class TestForward:
    def test_forward_text_to_convs(self, convs):
        src, t1, t2 = convs
        q = customer_msg(src)
        r = forward(q["id"], [t1, t2])
        assert r.status_code == 200, r.text
        sent = r.json()["sent"]
        assert {s["conversation_id"] for s in sent} == {t1, t2}
        for s in sent:
            assert s["delivery"] == "local"
            m = [x for x in msgs(s["conversation_id"]) if x["id"] == s["message_id"]][0]
            assert m["forwarded"] is True
            assert m["text"] == q["text"]
            assert m["author"] == "attendant"
            assert not m.get("reply_to")

    def test_forward_duplicate_ids_dedup(self, convs):
        q = customer_msg(convs[0])
        r = forward(q["id"], [convs[1], convs[1]])
        assert r.status_code == 200
        assert len(r.json()["sent"]) == 1

    def test_forward_attachment_keeps_file(self, convs):
        src, t1, _ = convs
        up = upload(src, "TEST_foto.png", b"\x89PNG\r\n\x1a\n" + os.urandom(64), "image/png", caption="TEST_legenda").json()
        r = forward(up["id"], [t1])
        assert r.status_code == 200
        s = r.json()["sent"][0]
        m = [x for x in msgs(t1) if x["id"] == s["message_id"]][0]
        assert m["forwarded"] is True
        assert m["attachment"].get("url") == up["attachment"].get("url")
        assert m["attachment"]["filename"] == "TEST_foto.png"
        assert m["attachment"]["kind"] == "image"
        assert m["text"] == "TEST_legenda"

    def test_forward_contact_card(self, convs):
        src, t1, _ = convs
        c = requests.post(f"{API}/conversations/{src}/contact-card", headers=h(), json={"name": "TEST_Card", "phone": "11 95555-4444"})
        assert c.status_code == 200, c.text
        r = forward(c.json()["id"], [t1])
        assert r.status_code == 200
        m = [x for x in msgs(t1) if x["id"] == r.json()["sent"][0]["message_id"]][0]
        assert m["contact"]["name"] == "TEST_Card"
        assert m["forwarded"] is True

    def test_forward_to_phone_creates_then_reuses(self, convs):
        q = customer_msg(convs[0])
        phone = f"11 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
        r1 = forward(q["id"], phones=[phone])
        assert r1.status_code == 200, r1.text
        s1 = r1.json()["sent"][0]
        track_phone_conv(s1["conversation_id"])
        assert s1["delivery"] == "failed"  # WhatsApp not paired in preview
        conv = mdb.conversations.find_one({"_id": s1["conversation_id"]})
        assert conv["customer_jid"].endswith("@s.whatsapp.net")
        r2 = forward(q["id"], phones=[phone])
        assert r2.json()["sent"][0]["conversation_id"] == s1["conversation_id"]
        # same phone + its conversation id together -> one delivery
        r3 = forward(q["id"], [s1["conversation_id"]], [phone])
        assert len(r3.json()["sent"]) == 1

    def test_forward_no_targets_400(self, convs):
        q = customer_msg(convs[0])
        assert forward(q["id"]).status_code == 400

    def test_forward_invalid_phone_400(self, convs):
        q = customer_msg(convs[0])
        assert forward(q["id"], phones=["1234567"]).status_code == 400  # passes Field(min_length=6), fails intl_digits
        # BUG: short phones (<6 chars) fail ContactCardBody validation inside the handler -> 500 instead of 400
        assert forward(q["id"], phones=["123"]).status_code == 400

    def test_forward_note_404(self, convs):
        n = send_text(convs[0], "TEST_nota2", kind="note").json()
        assert forward(n["id"], [convs[1]]).status_code == 404

    def test_forward_system_404(self, convs):
        mid = uuid.uuid4().hex
        mdb.messages.insert_one({"_id": mid, "conversation_id": convs[0], "author": "system", "text": "TEST_sys", "created_at": "2026-01-01T00:00:00+00:00"})
        assert forward(mid, [convs[1]]).status_code == 404

    def test_forward_unknown_404(self, convs):
        assert forward(uuid.uuid4().hex, [convs[1]]).status_code == 404

    def test_forward_unknown_conv_only(self, convs):
        q = customer_msg(convs[0])
        r = forward(q["id"], [uuid.uuid4().hex])
        print("unknown conv only ->", r.status_code, r.text)
        assert r.status_code in (200, 400, 404)

    def test_forward_member_role(self, convs):
        q = customer_msg(convs[0])
        r = forward(q["id"], [convs[2]], role="MEMBER")
        assert r.status_code == 200

    def test_forward_unauth_401(self, convs):
        r = requests.post(f"{API}/messages/x/forward", json={"conversation_ids": [convs[1]]})
        assert r.status_code in (401, 403)
