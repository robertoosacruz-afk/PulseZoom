# Iteration 30: edit (PUT /messages/{id}) and delete-for-everyone (DELETE /messages/{id}) of sent messages
import os
import random
from datetime import datetime, timedelta, timezone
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


def sim(jid=False):
    phone = f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": "TEST_It30Cli", "customer_phone": phone})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    if jid:
        mdb.conversations.update_one({"_id": cid}, {"$set": {"customer_jid": f"55219{random.randint(10**7, 10**8 - 1)}@s.whatsapp.net"}})
    return cid


def send(cid, text="TEST_msg", kind=None, role="ADMIN"):
    body = {"text": text}
    if kind:
        body["kind"] = kind
    r = requests.post(f"{API}/conversations/{cid}/messages", headers=h(role), json=body)
    assert r.status_code == 200, r.text
    return r.json()


def backdate(mid, **delta):
    mdb.messages.update_one({"_id": mid}, {"$set": {"created_at": (datetime.now(timezone.utc) - timedelta(**delta)).isoformat()}})


def msgs(cid):
    return {m["id"]: m for m in requests.get(f"{API}/conversations/{cid}/messages", headers=h()).json()}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    orig = mdb.wa_connection.find_one({"_id": "singleton"}, {"paired": 1})
    yield
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": bool((orig or {}).get("paired"))}})
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        if pk:
            mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}})


@pytest.fixture
def paired():
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}}, upsert=True)
    yield
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})


# ---- local (no WhatsApp) edit ----
class TestEditLocal:
    def test_edit_persists(self):
        cid = sim()
        m = send(cid, "TEST_erro")
        r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "  TEST_certo  "})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["text"] == "TEST_certo" and d["edited"] is True and d["edited_by_name"]
        g = msgs(cid)[m["id"]]
        assert g["text"] == "TEST_certo" and g["edited"] is True and "_id" not in g

    def test_member_can_edit_admin_message(self):
        cid = sim()
        m = send(cid, "TEST_admin")
        r = requests.put(f"{API}/messages/{m['id']}", headers=h("MEMBER"), json={"text": "TEST_by_member"})
        assert r.status_code == 200, r.text

    def test_blank_text_422(self):
        cid = sim()
        m = send(cid)
        for t in ("", "   "):
            r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": t})
            assert r.status_code == 422, (t, r.status_code, r.text)

    def test_contact_and_attachment_400(self):
        cid = sim()
        r = requests.post(f"{API}/conversations/{cid}/contact-card", headers=h(), json={"name": "TEST_Card", "phone": "+5521999998888"})
        assert r.status_code == 200, r.text
        r2 = requests.put(f"{API}/messages/{r.json()['id']}", headers=h(), json={"text": "x"})
        assert r2.status_code == 400, r2.text
        m = send(cid)
        mdb.messages.update_one({"_id": m["id"]}, {"$set": {"attachment": {"kind": "image", "file_id": "TEST_nofile", "filename": "a.png"}}})
        r3 = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "x"})
        assert r3.status_code == 400, r3.text
        mdb.messages.update_one({"_id": m["id"]}, {"$unset": {"attachment": ""}})

    def test_older_than_15min_409(self):
        cid = sim()
        m = send(cid)
        backdate(m["id"], minutes=16)
        r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "x"})
        assert r.status_code == 409 and "15 minutos" in r.json()["detail"]

    def test_customer_note_system_404(self):
        cid = sim()
        all_m = list(msgs(cid).values())
        cust = [m for m in all_m if m["author"] == "customer"][0]
        note = send(cid, "TEST_note", kind="note")
        for mid in (cust["id"], note["id"], "nonexistent_id"):
            assert requests.put(f"{API}/messages/{mid}", headers=h(), json={"text": "x"}).status_code == 404
            assert requests.delete(f"{API}/messages/{mid}", headers=h()).status_code == 404
        sysm = [m for m in all_m if m["author"] == "system"]
        for s in sysm[:1]:
            assert requests.put(f"{API}/messages/{s['id']}", headers=h(), json={"text": "x"}).status_code == 404

    def test_unauth_401(self):
        assert requests.put(f"{API}/messages/x", json={"text": "x"}).status_code in (401, 403)
        assert requests.delete(f"{API}/messages/x").status_code in (401, 403)


# ---- local delete ----
class TestDeleteLocal:
    def test_delete_flow(self):
        cid = sim()
        first = send(cid, "TEST_first")
        r = requests.post(f"{API}/conversations/{cid}/messages", headers=h(), json={"text": "TEST_reply", "reply_to_id": first["id"]})
        assert r.status_code == 200, r.text
        m = r.json()
        d = requests.delete(f"{API}/messages/{m['id']}", headers=h())
        assert d.status_code == 200, d.text
        dj = d.json()
        assert dj["deleted"] is True and dj["text"] == "" and dj["deleted_by_name"] and "reply_to" not in dj
        g = msgs(cid)[m["id"]]
        assert g["deleted"] is True and g["text"] == "" and "reply_to" not in g
        conv = requests.get(f"{API}/conversations/{cid}", headers=h()).json()
        assert conv["last_message"] == "Mensagem apagada"
        # second delete / edit deleted / forward deleted / retry deleted
        assert requests.delete(f"{API}/messages/{m['id']}", headers=h()).status_code == 404
        assert requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "x"}).status_code == 404
        other = sim()
        assert requests.post(f"{API}/messages/{m['id']}/forward", headers=h(), json={"conversation_ids": [other]}).status_code == 404
        mdb.messages.update_one({"_id": m["id"]}, {"$set": {"delivery": "failed"}})
        assert requests.post(f"{API}/messages/{m['id']}/retry", headers=h()).status_code == 404

    def test_delete_not_latest_keeps_last_message(self):
        cid = sim()
        a = send(cid, "TEST_a")
        send(cid, "TEST_b")
        assert requests.delete(f"{API}/messages/{a['id']}", headers=h()).status_code == 200
        assert requests.get(f"{API}/conversations/{cid}", headers=h()).json()["last_message"] != "Mensagem apagada"

    def test_delete_contact_card_unsets_contact(self):
        cid = sim()
        r = requests.post(f"{API}/conversations/{cid}/contact-card", headers=h(), json={"name": "TEST_Card", "phone": "+5521999998888"})
        mid = r.json()["id"]
        assert requests.delete(f"{API}/messages/{mid}", headers=h("MEMBER")).status_code == 200
        g = msgs(cid)[mid]
        assert "contact" not in g and g["deleted"] is True

    def test_window_48h(self):
        cid = sim()
        a, b = send(cid, "TEST_old"), send(cid, "TEST_47h")
        backdate(a["id"], hours=49)
        backdate(b["id"], hours=47)
        r = requests.delete(f"{API}/messages/{a['id']}", headers=h())
        assert r.status_code == 409 and "48 horas" in r.json()["detail"]
        assert requests.delete(f"{API}/messages/{b['id']}", headers=h()).status_code == 200


# ---- WhatsApp path (simulated pairing) ----
class TestWhatsAppPath:
    def test_queued_job_edit_then_delete_cancels(self, paired):
        cid = sim(jid=True)
        m = send(cid, "TEST_wa_erro")
        assert m["delivery"] == "queued"
        r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "TEST_wa_certo"})
        assert r.status_code == 200, r.text
        jobs = list(mdb.wa_outbox.find({"message_id": m["id"]}))
        assert len(jobs) == 1 and "action" not in jobs[0]
        assert jobs[0]["text"].startswith("*") and " | PulseZoom:*\nTEST_wa_certo" in jobs[0]["text"]
        assert "edit_delivery" not in r.json()
        d = requests.delete(f"{API}/messages/{m['id']}", headers=h())
        assert d.status_code == 200
        jobs = list(mdb.wa_outbox.find({"message_id": m["id"]}))
        assert len(jobs) == 1 and jobs[0]["status"] == "cancelled"
        assert "revoke_delivery" not in d.json()

    def test_sent_message_edit_and_revoke_jobs(self, paired):
        cid = sim(jid=True)
        m = send(cid, "TEST_wa_sent")
        mdb.wa_outbox.update_many({"message_id": m["id"]}, {"$set": {"status": "sent"}})
        mdb.messages.update_one({"_id": m["id"]}, {"$set": {"wa_id": "TEST_WAID1", "delivery": "sent"}})
        r = requests.put(f"{API}/messages/{m['id']}", headers=h("MEMBER"), json={"text": "TEST_wa_new"})
        assert r.status_code == 200, r.text
        assert r.json()["edit_delivery"] == "queued"
        ej = mdb.wa_outbox.find_one({"message_id": m["id"], "action": "edit"})
        assert ej and ej["target_wa_id"] == "TEST_WAID1" and ej["status"] == "queued"
        # signature is the original author (admin), not the editor
        admin = mdb.users.find_one({"email": "qa-admin+clerk_test@example.com"})
        print("edit job text:", ej["text"], "| admin name:", admin.get("name"), admin.get("signature_name"))
        assert ej["text"].endswith(":*\nTEST_wa_new") and " | PulseZoom:*" in ej["text"]
        assert msgs(cid)[m["id"]]["edit_delivery"] == "queued"
        # retry ignores action jobs
        mdb.wa_outbox.delete_many({"message_id": m["id"], "action": {"$exists": False}})
        mdb.messages.update_one({"_id": m["id"]}, {"$set": {"delivery": "failed"}})
        rr = requests.post(f"{API}/messages/{m['id']}/retry", headers=h())
        assert rr.status_code == 409, rr.text
        mdb.wa_outbox.update_many({"message_id": m["id"], "action": "edit"}, {"$set": {"status": "sent"}})
        d = requests.delete(f"{API}/messages/{m['id']}", headers=h())
        assert d.status_code == 200, d.text
        assert d.json()["revoke_delivery"] == "queued"
        rj = mdb.wa_outbox.find_one({"message_id": m["id"], "action": "revoke"})
        assert rj and rj["target_wa_id"] == "TEST_WAID1" and rj["status"] == "queued"
        mdb.wa_outbox.delete_many({"message_id": m["id"]})

    def test_not_paired_with_wa_id_409(self):
        cid = sim(jid=True)
        m = send(cid, "TEST_unpaired")
        assert m["delivery"] == "failed"
        mdb.wa_outbox.delete_many({"message_id": m["id"]})
        mdb.messages.update_one({"_id": m["id"]}, {"$set": {"wa_id": "TEST_WAID2"}})
        assert requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "x"}).status_code == 409
        assert requests.delete(f"{API}/messages/{m['id']}", headers=h()).status_code == 409
        assert msgs(cid)[m["id"]].get("deleted") is not True
