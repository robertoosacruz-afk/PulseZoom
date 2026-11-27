# Iteration 34: banner image replace / one-off broadcast image, unknown-number naming, call -> contact + conversation
import asyncio
import io
import os
import pickle
import random
import sys
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
CONVS, PKS, BANNERS, BCS, FILES = [], [], [], [], []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def png(color="red", size=(40, 30)):
    b = io.BytesIO()
    Image.new("RGB", size, color).save(b, "PNG")
    return b.getvalue()


def rnd_phone():
    return f"+55229{random.randint(10**7, 10**8 - 1)}"


def run(coro_fn):
    """Fresh motor client per loop to avoid cross-loop issues."""
    async def wrap():
        import core
        from motor.motor_asyncio import AsyncIOMotorClient
        cli = AsyncIOMotorClient(os.environ["MONGO_URL"])
        newdb = cli[os.environ["DB_NAME"]]
        import automation, wa_bridge
        old = (core.db, automation.db, wa_bridge.db)
        core.db = automation.db = wa_bridge.db = newdb
        try:
            return await coro_fn()
        finally:
            core.db, automation.db, wa_bridge.db = old
    return asyncio.run(wrap())


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    orig = mdb.wa_connection.find_one({"_id": "singleton"})
    pickle.dump(orig, open("/tmp/iter34_wa_orig.pkl", "wb"))
    yield
    mdb.wa_connection.replace_one({"_id": "singleton"}, orig)
    for bid in BCS:
        for j in mdb.wa_outbox.find({"broadcast_id": bid}):
            mdb.messages.delete_one({"_id": j.get("message_id")})
        mdb.wa_outbox.delete_many({"broadcast_id": bid})
        mdb.broadcasts.delete_one({"_id": bid})
    for b in BANNERS:
        requests.delete(f"{API}/banners/{b}", headers=h())
    for cid in CONVS:
        c = mdb.conversations.find_one({"_id": cid}, {"phone_key": 1})
        if c and c.get("phone_key"):
            mdb.contacts.delete_many({"phone_key": c["phone_key"], "name": {"$regex": "TEST_"}})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        if pk:
            mdb.contacts.delete_many({"phone_key": pk, "$or": [{"name": {"$regex": "TEST_"}}, {"source": "call"}]})
            for c in mdb.conversations.find({"phone_key": pk}):
                mdb.messages.delete_many({"conversation_id": c["_id"]})
                mdb.conversations.delete_one({"_id": c["_id"]})
    for f in FILES:
        mdb.files.update_one({"_id": f}, {"$set": {"is_deleted": True}})


def make_banner(color="green"):
    r = requests.post(f"{API}/banners", headers=h(), files={"file": ("TEST_b.png", png(color), "image/png")}, data={"title": "TEST_banner34"})
    assert r.status_code == 200, r.text
    BANNERS.append(r.json()["id"])
    return r.json()


# ---- banner image replace ----
class TestBannerImage:
    def test_replace_image_soft_deletes_old(self):
        b = make_banner()
        old_fid = b["image"]["file_id"]
        r = requests.put(f"{API}/banners/{b['id']}/image", headers=h(), files={"file": ("edit.png", png("blue"), "image/png")})
        assert r.status_code == 200, r.text
        new = r.json()
        assert new["id"] == b["id"] and new["image"]["file_id"] != old_fid
        lst = {x["id"]: x for x in requests.get(f"{API}/banners", headers=h()).json()}
        assert lst[b["id"]]["image"]["file_id"] == new["image"]["file_id"]
        assert mdb.files.find_one({"_id": old_fid})["is_deleted"] is True
        assert mdb.files.find_one({"_id": new["image"]["file_id"]})["is_deleted"] is False

    def test_replace_keeps_old_if_referenced(self):
        b = make_banner("yellow")
        old_fid = b["image"]["file_id"]
        cid = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": "TEST_I34Ref", "customer_phone": rnd_phone()}).json()["conversation_id"]
        CONVS.append(cid)
        s = requests.post(f"{API}/banners/{b['id']}/send", headers=h(), json={"conversation_ids": [cid], "caption": "TEST"})
        assert s.status_code == 200, s.text
        r = requests.put(f"{API}/banners/{b['id']}/image", headers=h(), files={"file": ("e.png", png("pink"), "image/png")})
        assert r.status_code == 200
        assert mdb.files.find_one({"_id": old_fid})["is_deleted"] is False

    def test_replace_non_image_400_and_unknown_404(self):
        b = make_banner()
        r = requests.put(f"{API}/banners/{b['id']}/image", headers=h(), files={"file": ("x.png", b"not image", "image/png")})
        assert r.status_code == 400
        assert requests.put(f"{API}/banners/nope/image", headers=h(), files={"file": ("e.png", png(), "image/png")}).status_code == 404
        assert requests.put(f"{API}/banners/{b['id']}/image", files={"file": ("e.png", png(), "image/png")}).status_code in (401, 403)

    def test_one_off_image(self):
        r = requests.post(f"{API}/banners/images", headers=h(), files={"file": ("o.png", png("purple"), "image/png")})
        assert r.status_code == 200, r.text
        img = r.json()
        assert img["file_id"] and img.get("kind") == "image"
        FILES.append(img["file_id"])
        assert mdb.files.find_one({"_id": img["file_id"]})["purpose"] == "broadcast"
        assert requests.post(f"{API}/banners/images", headers=h(), files={"file": ("o.txt", b"hello", "text/plain")}).status_code == 400


# ---- broadcast with one-off image ----
class TestBroadcastOneOff:
    def test_broadcast_uses_one_off_image(self):
        due = date.today() + timedelta(days=2)
        cids = []
        for nm in ("TEST_I34 Ana", "TEST_I34 Bia"):
            cid = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": nm, "customer_phone": rnd_phone()}).json()["conversation_id"]
            CONVS.append(cid)
            mdb.conversations.update_one({"_id": cid}, {"$set": {"customer_jid": f"55229{random.randint(10**7, 10**8 - 1)}@s.whatsapp.net"}})
            assert requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": due.isoformat()}).status_code == 200
            cids.append(cid)
        b = make_banner()
        one = requests.post(f"{API}/banners/images", headers=h(), files={"file": ("o.png", png("orange"), "image/png")}).json()
        FILES.append(one["file_id"])
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            # unknown / other user's image -> 404
            assert requests.post(f"{API}/banners/{b['id']}/broadcast", headers=h(), json={"caption": "", "image_file_id": "nope"}).status_code == 404
            other = requests.post(f"{API}/banners/images", headers=h("MEMBER"), files={"file": ("m.png", png("gray"), "image/png")})
            assert other.status_code == 200, other.text
            FILES.append(other.json()["file_id"])
            assert requests.post(f"{API}/banners/{b['id']}/broadcast", headers=h(), json={"caption": "", "image_file_id": other.json()["file_id"]}).status_code == 404
            assert mdb.broadcasts.count_documents({"banner_id": b["id"]}) == 0
            r = requests.post(f"{API}/banners/{b['id']}/broadcast", headers=h(), json={"caption": "Oi {primeiro_nome}", "image_file_id": one["file_id"]})
            assert r.status_code == 200, r.text
            BCS.append(r.json()["broadcast_id"])
            assert r.json()["queued"] == 2
            jobs = list(mdb.wa_outbox.find({"broadcast_id": r.json()["broadcast_id"]}))
            assert len(jobs) == 2
            for j in jobs:
                m = mdb.messages.find_one({"_id": j["message_id"]})
                assert m["attachment"]["file_id"] == one["file_id"], m["attachment"]
            # saved banner unchanged
            assert {x["id"]: x for x in requests.get(f"{API}/banners", headers=h()).json()}[b["id"]]["image"]["file_id"] == b["image"]["file_id"]
        finally:
            requests.post(f"{API}/broadcasts/{BCS[-1]}/cancel", headers=h()) if BCS else None
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})


# ---- unknown numbers naming ----
class TestUnknownName:
    def test_unknown_name_pure(self):
        import automation
        assert automation.unknown_name("+5522981298242", "Nando") == "+55 22 98129-8242 · Nando"
        assert automation.unknown_name("+5522981298242", "+5522981298242") == "+55 22 98129-8242"
        assert automation.unknown_name("+5522981298242", None) == "+55 22 98129-8242"
        assert automation.pretty_phone("+552281298242") == "+55 22 8129-8242"

    def test_ingest_new_and_rename_and_saved(self):
        import automation
        from core import phone_key
        p_new, p_old, p_saved = rnd_phone(), rnd_phone(), rnd_phone()
        PKS.extend([phone_key(p_new), phone_key(p_old), phone_key(p_saved)])
        old_cid = "TEST_I34_old_" + str(random.randint(1, 10**9))
        mdb.conversations.insert_one({"_id": old_cid, "customer_name": "TEST_PushOnly", "customer_phone": p_old, "phone_key": phone_key(p_old),
                                      "customer_jid": p_old[1:] + "@s.whatsapp.net", "is_group": False, "status": "open", "tags": [],
                                      "unread": 0, "last_message": "", "last_message_at": "2026-01-01T00:00:00+00:00", "created_at": "2026-01-01T00:00:00+00:00"})
        CONVS.append(old_cid)
        mdb.contacts.insert_one({"_id": "TEST_I34_c_" + str(random.randint(1, 10**9)), "name": "TEST_Saved Person", "phone": p_saved, "phone_key": phone_key(p_saved)})

        async def go():
            a, _ = await automation.ingest_customer_message(automation.Inbound(text="TEST oi", name="Push", phone=p_new, jid=p_new[1:] + "@s.whatsapp.net", allow_auto_reply=False))
            b, _ = await automation.ingest_customer_message(automation.Inbound(text="TEST oi", name="Push2", phone=p_old, jid=p_old[1:] + "@s.whatsapp.net", allow_auto_reply=False))
            c, _ = await automation.ingest_customer_message(automation.Inbound(text="TEST oi", name="PushS", phone=p_saved, jid=p_saved[1:] + "@s.whatsapp.net", allow_auto_reply=False))
            return a, b, c
        a, b, c = run(go)
        CONVS.extend([a, c])
        pp = automation.pretty_phone
        assert mdb.conversations.find_one({"_id": a})["customer_name"] == f"{pp(p_new)} · Push"
        assert b == old_cid
        assert mdb.conversations.find_one({"_id": b})["customer_name"] == f"{pp(p_old)} · Push2"
        assert mdb.conversations.find_one({"_id": c})["customer_name"] == "TEST_Saved Person"
        # second message on renamed conv keeps name (already contains number)
        run(lambda: automation.ingest_customer_message(automation.Inbound(text="TEST 2", name="Other", phone=p_old, jid=p_old[1:] + "@s.whatsapp.net", allow_auto_reply=False)))
        assert mdb.conversations.find_one({"_id": b})["customer_name"] == f"{pp(p_old)} · Push2"


# ---- calls ----
class TestCalls:
    def test_save_caller_contact_idempotent(self):
        import automation
        from core import phone_key
        p = rnd_phone()
        PKS.append(phone_key(p))
        run(lambda: automation.save_caller_contact(p))
        run(lambda: automation.save_caller_contact(p))
        docs = list(mdb.contacts.find({"phone_key": phone_key(p)}))
        assert len(docs) == 1 and docs[0]["source"] == "call" and docs[0]["name"] == automation.pretty_phone(p)
        run(lambda: automation.save_caller_contact(""))  # no crash

    @pytest.mark.parametrize("block", [False, True])
    def test_on_call_creates_conversation_and_contact(self, block, monkeypatch):
        import wa_bridge, automation
        from core import phone_key
        p = rnd_phone()
        PKS.append(phone_key(p))
        user = SimpleNamespace(User=p[1:], Server="s.whatsapp.net")
        meta = SimpleNamespace(callID="TEST_call", callCreatorAlt=SimpleNamespace(User="", Server=""))
        setattr(meta, "from", user)
        ev = SimpleNamespace(basicCallMeta=meta)
        rejected, sent = [], []

        class FakeClient:
            async def reject_call(self, *a):
                rejected.append(a)

        orig_settings = wa_bridge.get_settings

        async def fake_settings():
            s = await orig_settings()
            return {**s, "calls": {**s["calls"], "block": block, "message": "TEST_call_msg"}}
        monkeypatch.setattr(wa_bridge, "get_settings", fake_settings)
        bridge = wa_bridge.WhatsAppBridge.__new__(wa_bridge.WhatsAppBridge)

        async def fake_send(jid, text):
            sent.append(text)
            return None
        bridge.send_text = fake_send
        run(lambda: bridge._on_call(FakeClient(), ev))
        conv = mdb.conversations.find_one({"customer_jid": f"{p[1:]}@s.whatsapp.net"})
        assert conv, "conversation not created"
        CONVS.append(conv["_id"])
        assert conv["customer_name"] == automation.pretty_phone(p)
        assert mdb.contacts.count_documents({"phone_key": phone_key(p), "source": "call"}) == 1
        sys_texts = [m["text"] for m in mdb.messages.find({"conversation_id": conv["_id"]})]
        print("messages:", sys_texts)
        assert bool(rejected) == block
        assert ("Ligação recusada automaticamente." in sys_texts) == block
        assert "Ligação recebida." not in sys_texts  # new chat: the customer "[Ligação recebida]" message is enough
        assert (sent == ["TEST_call_msg"]) == block
