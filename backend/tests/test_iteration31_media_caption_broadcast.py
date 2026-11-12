# Iteration 31: caption edit of media, customer-side edit/delete (apply_remote_change), broadcast progress/pause/resume/cancel
import asyncio
import io
import os
import random
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
CONVS, PKS, BANNERS, BCS = [], [], [], []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def sim(name="TEST_It31Cli", jid=False):
    phone = f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": name, "customer_phone": phone})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    if jid:
        mdb.conversations.update_one({"_id": cid}, {"$set": {"customer_jid": f"55219{random.randint(10**7, 10**8 - 1)}@s.whatsapp.net"}})
    return cid


def png(color="red"):
    b = io.BytesIO()
    Image.new("RGB", (40, 30), color).save(b, "PNG")
    return b.getvalue()


def attach(cid, name, data, ctype, caption="TEST_cap"):
    r = requests.post(f"{API}/conversations/{cid}/attachments", headers=h(), files={"file": (name, data, ctype)}, data={"caption": caption})
    assert r.status_code == 200, r.text
    return r.json()


def msgs(cid):
    return {m["id"]: m for m in requests.get(f"{API}/conversations/{cid}/messages", headers=h()).json()}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    orig = mdb.wa_connection.find_one({"_id": "singleton"}, {"paired": 1})
    yield
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": bool((orig or {}).get("paired"))}})
    for bid in BCS:
        mdb.wa_outbox.delete_many({"broadcast_id": bid})
        mdb.broadcasts.delete_one({"_id": bid})
    for b in BANNERS:
        requests.delete(f"{API}/banners/{b}", headers=h())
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


# ---- caption edit ----
class TestCaptionEdit:
    def test_edit_caption_image_video_document(self):
        cid = sim()
        for name, data, ct in (("a.png", png(), "image/png"), ("v.mp4", b"\x00\x00\x00\x18ftypmp42" + b"0" * 100, "video/mp4"),
                               ("d.pdf", b"%PDF-1.4 test", "application/pdf")):
            m = attach(cid, name, data, ct)
            kind = m["attachment"]["kind"]
            r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": f"TEST_new_{kind}"})
            assert r.status_code == 200, (kind, r.text)
            assert r.json()["text"] == f"TEST_new_{kind}" and r.json()["edited"] is True
            assert msgs(cid)[m["id"]]["text"] == f"TEST_new_{kind}"
            r2 = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "   "})
            assert r2.status_code == 200, (kind, r2.status_code, r2.text)
            assert msgs(cid)[m["id"]]["text"] == ""

    def test_audio_sticker_contact_400(self):
        cid = sim()
        a = attach(cid, "s.mp3", b"ID3" + b"0" * 200, "audio/mpeg", caption="")
        assert a["attachment"]["kind"] == "audio"
        assert requests.put(f"{API}/messages/{a['id']}", headers=h(), json={"text": "x"}).status_code == 400
        s = attach(cid, "st.png", png("blue"), "image/png", caption="")
        mdb.messages.update_one({"_id": s["id"]}, {"$set": {"attachment.sticker": True}})
        assert requests.put(f"{API}/messages/{s['id']}", headers=h(), json={"text": "x"}).status_code == 400
        c = requests.post(f"{API}/conversations/{cid}/contact-card", headers=h(), json={"name": "TEST_Card", "phone": "+5521999998888"}).json()
        assert requests.put(f"{API}/messages/{c['id']}", headers=h(), json={"text": "x"}).status_code == 400

    def test_text_blank_still_422(self):
        cid = sim()
        m = requests.post(f"{API}/conversations/{cid}/messages", headers=h(), json={"text": "TEST_t"}).json()
        assert requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": " "}).status_code == 422

    def test_paired_edit_job_media_kind(self, paired):
        cid = sim(jid=True)
        for name, data, ct, kind in (("a.png", png(), "image/png", "image"), ("d.pdf", b"%PDF-1.4 t", "application/pdf", "document")):
            m = attach(cid, name, data, ct)
            assert m["delivery"] == "queued"
            mdb.wa_outbox.update_many({"message_id": m["id"]}, {"$set": {"status": "sent"}})
            mdb.messages.update_one({"_id": m["id"]}, {"$set": {"wa_id": f"TEST_WA_{kind}", "delivery": "sent"}})
            r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "TEST_cap2"})
            assert r.status_code == 200, r.text
            assert r.json()["edit_delivery"] == "queued"
            ej = mdb.wa_outbox.find_one({"message_id": m["id"], "action": "edit"})
            assert ej and ej["media_kind"] == kind and ej["target_wa_id"] == f"TEST_WA_{kind}"
            assert ej["text"].endswith(":*\nTEST_cap2")
            mdb.wa_outbox.delete_many({"message_id": m["id"]})

    def test_paired_queued_image_caption_updates_pending_job(self, paired):
        cid = sim(jid=True)
        m = attach(cid, "a.png", png(), "image/png")
        r = requests.put(f"{API}/messages/{m['id']}", headers=h(), json={"text": "TEST_q"})
        assert r.status_code == 200, r.text
        jobs = list(mdb.wa_outbox.find({"message_id": m["id"]}))
        print("pending job keys:", {k: jobs[0].get(k) for k in ("text", "caption")})
        assert len(jobs) == 1 and "action" not in jobs[0]
        # caption of file jobs is in 'caption' field; check that it was updated
        assert "TEST_q" in (jobs[0].get("caption") or ""), f"pending file job caption not updated: {jobs[0].get('caption')!r}"
        mdb.wa_outbox.delete_many({"message_id": m["id"]})


# ---- customer-side changes ----
class TestRemoteChange:
    def test_apply_remote_change(self):
        cid = sim()
        cust = [m for m in msgs(cid).values() if m["author"] == "customer"][0]
        c2 = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "TEST_will_edit", "customer_name": "TEST_It31Cli",
                                                                              "customer_phone": mdb.conversations.find_one({"_id": cid})["customer_phone"]})
        assert c2.status_code == 200
        cust2 = [m for m in msgs(cid).values() if m["author"] == "customer" and m["text"] == "TEST_will_edit"][0]
        att = requests.post(f"{API}/conversations/{cid}/messages", headers=h(), json={"text": "TEST_att"}).json()
        mdb.messages.update_one({"_id": cust["id"]}, {"$set": {"wa_id": "TEST_RC_DEL"}})
        mdb.messages.update_one({"_id": cust2["id"]}, {"$set": {"wa_id": "TEST_RC_EDIT"}})
        mdb.messages.update_one({"_id": att["id"]}, {"$set": {"wa_id": "TEST_RC_ATT"}})
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        import automation

        async def run():
            await automation.apply_remote_change("TEST_RC_EDIT", "*Fulano | PulseZoom:*\nTEST_edited_by_cli")
            await automation.apply_remote_change("TEST_RC_DEL", None)
            await automation.apply_remote_change("TEST_RC_ATT", None)
            await automation.apply_remote_change("TEST_RC_NONE", None)
        asyncio.run(run())
        g = msgs(cid)
        assert g[cust2["id"]]["text"] == "TEST_edited_by_cli" and g[cust2["id"]]["edited"] is True
        assert g[cust["id"]].get("customer_deleted") is True and g[cust["id"]]["text"] == "oi"
        assert g[att["id"]]["deleted"] is True and g[att["id"]]["text"] == ""
        for k in ("TEST_RC_DEL", "TEST_RC_EDIT", "TEST_RC_ATT"):
            mdb.messages.update_one({"wa_id": k}, {"$unset": {"wa_id": ""}})


# ---- broadcasts ----
class TestBroadcast:
    def _setup(self):
        due = date.today() + timedelta(days=3)
        cids = []
        for nm in ("TEST_Ana Souza", "TEST_Bia Lima", "TEST_Caio Reis"):
            cid = sim(nm, jid=True)
            r = requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": due.isoformat()})
            assert r.status_code == 200, r.text
            cids.append(cid)
        r = requests.post(f"{API}/banners", headers=h(), files={"file": ("TEST_banner.png", png("green"), "image/png")}, data={"title": "TEST_banner31"})
        assert r.status_code == 200, r.text
        BANNERS.append(r.json()["id"])
        return cids, r.json()["id"], due

    def test_broadcast_full_flow(self, paired):
        cids, bid, due = self._setup()
        r = requests.post(f"{API}/banners/{bid}/broadcast", headers=h(), json={"caption": "Oi {primeiro_nome}, {nome}! Vence {vencimento}"})
        assert r.status_code == 200, r.text
        bc = r.json()["broadcast_id"]
        BCS.append(bc)
        assert r.json()["queued"] >= 3
        dd = due.strftime("%d/%m/%Y")
        for cid, nm in zip(cids, ("TEST_Ana Souza", "TEST_Bia Lima", "TEST_Caio Reis")):
            bm = [m for m in msgs(cid).values() if m.get("attachment") and m["author"] == "attendant"]
            assert bm and bm[-1]["text"] == f"Oi {nm.split()[0]}, {nm}! Vence {dd}", bm[-1]["text"]
        # 409 duplicate
        assert requests.post(f"{API}/banners/{bid}/broadcast", headers=h(), json={"caption": ""}).status_code == 409
        lst = {b["id"]: b for b in requests.get(f"{API}/broadcasts", headers=h()).json()}
        b = lst[bc]
        assert b["status"] == "running" and b["pending"] == b["total"] and b["sent"] == 0 and b["failed"] == 0
        # mark first job sent and second failed
        jobs = list(mdb.wa_outbox.find({"broadcast_id": bc}).sort("created_at", 1))
        mdb.wa_outbox.update_one({"_id": jobs[0]["_id"]}, {"$set": {"status": "sent"}})
        mdb.wa_outbox.update_one({"_id": jobs[1]["_id"]}, {"$set": {"status": "failed"}})
        p = requests.post(f"{API}/broadcasts/{bc}/pause", headers=h())
        assert p.status_code == 200, p.text
        pj = p.json()
        assert pj["status"] == "paused" and pj["sent"] == 1 and pj["failed"] == 1 and pj["paused"] == b["total"] - 2 and pj["pending"] == 0
        assert mdb.wa_outbox.count_documents({"broadcast_id": bc, "status": "paused"}) == b["total"] - 2
        assert requests.post(f"{API}/broadcasts/{bc}/pause", headers=h()).status_code == 409
        assert requests.post(f"{API}/banners/{bid}/broadcast", headers=h(), json={"caption": ""}).status_code == 409
        rs = requests.post(f"{API}/broadcasts/{bc}/resume", headers=h())
        assert rs.status_code == 200 and rs.json()["status"] == "running"
        q = list(mdb.wa_outbox.find({"broadcast_id": bc, "status": "queued"}).sort("created_at", 1))
        assert len(q) == b["total"] - 2
        ts = [datetime.fromisoformat(j["created_at"]) for j in q]
        for a, c in zip(ts, ts[1:]):
            assert 5 <= (c - a).total_seconds() <= 10.001
        assert abs((ts[0] - datetime.now(ts[0].tzinfo)).total_seconds()) < 30
        # cancel
        left_msgs = [j["message_id"] for j in q]
        cn = requests.post(f"{API}/broadcasts/{bc}/cancel", headers=h())
        assert cn.status_code == 200, cn.text
        assert cn.json()["status"] == "cancelled" and cn.json()["cancelled"] == len(q)
        assert mdb.messages.count_documents({"_id": {"$in": left_msgs}}) == 0
        assert mdb.messages.count_documents({"_id": {"$in": [jobs[0]["message_id"], jobs[1]["message_id"]]}}) == 2
        assert requests.post(f"{API}/broadcasts/{bc}/cancel", headers=h()).status_code == 409
        assert requests.post(f"{API}/broadcasts/nope/pause", headers=h()).status_code == 404

    def test_broadcast_done_status(self, paired):
        cids, bid, _ = self._setup()
        r = requests.post(f"{API}/banners/{bid}/broadcast", headers=h(), json={"caption": ""})
        assert r.status_code == 200, r.text
        bc = r.json()["broadcast_id"]
        BCS.append(bc)
        mdb.wa_outbox.update_many({"broadcast_id": bc}, {"$set": {"status": "sent"}})
        b = {x["id"]: x for x in requests.get(f"{API}/broadcasts", headers=h()).json()}[bc]
        assert b["status"] == "done" and b["sent"] == b["total"]
        assert mdb.broadcasts.find_one({"_id": bc})["status"] == "done"
        # new broadcast for same banner allowed after done
        r2 = requests.post(f"{API}/banners/{bid}/broadcast", headers=h(), json={"caption": ""})
        assert r2.status_code == 200, r2.text
        BCS.append(r2.json()["broadcast_id"])
        requests.post(f"{API}/broadcasts/{r2.json()['broadcast_id']}/cancel", headers=h())

    def test_broadcast_unauth_and_unpaired(self):
        assert requests.get(f"{API}/broadcasts").status_code in (401, 403)
        assert requests.post(f"{API}/banners/x/broadcast", headers=h(), json={"caption": ""}).status_code == 404
