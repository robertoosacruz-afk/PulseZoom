# Iteration 29: sticker folders (pack/move), use_count on send, banner caption, due audience, broadcast scheduling
import io
import os
import random
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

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
CONVS, PKS, BANNERS, STICKERS, MSGS = [], [], [], [], []
TODAY = datetime.now(ZoneInfo("America/Sao_Paulo")).date()


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def img(color=(255, 0, 0, 255)):
    b = io.BytesIO()
    Image.new("RGBA", (200, 200), color).save(b, "PNG")
    return b.getvalue()


def sim(name="TEST_It29Cli", jid=False):
    phone = f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": name, "customer_phone": phone})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    if jid:
        mdb.conversations.update_one({"_id": cid}, {"$set": {"customer_jid": f"55219{random.randint(10**7, 10**8 - 1)}@s.whatsapp.net"}})
    return cid


def due(cid, d):
    r = requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": d.isoformat()})
    assert r.status_code == 200, r.text
    return r.json()["billing"]


def add_sticker():
    r = requests.post(f"{API}/stickers", headers=h(), files=[("files", ("TEST_it29.png", img(), "image/png"))])
    assert r.status_code == 200, r.text
    s = r.json()["added"][0]
    STICKERS.append(s["id"])
    return s


def add_banner():
    r = requests.post(f"{API}/banners", headers=h(), files={"file": ("TEST_b29.png", img(), "image/png")}, data={"title": "TEST_B29"})
    assert r.status_code == 200, r.text
    BANNERS.append(r.json()["id"])
    return r.json()


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        if pk:
            mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}})
    for b in BANNERS:
        mdb.banners.delete_one({"_id": b})
    for s in STICKERS:
        mdb.stickers.delete_one({"_id": s})


# Sticker folders
class TestStickerFolders:
    def test_default_pack_and_use_count(self):
        s = add_sticker()
        assert s["pack"] == "Geral" and s["use_count"] == 0
        lst = {x["id"]: x for x in requests.get(f"{API}/stickers", headers=h()).json()}
        assert lst[s["id"]]["pack"] == "Geral" and lst[s["id"]]["use_count"] == 0

    def test_move_and_validation(self):
        a, b = add_sticker(), add_sticker()
        r = requests.post(f"{API}/stickers/move", headers=h("MEMBER"), json={"ids": [a["id"], b["id"]], "pack": "  TEST_Pasta  "})
        assert r.status_code == 200, r.text
        assert r.json() == {"moved": 2, "pack": "TEST_Pasta"}
        lst = {x["id"]: x for x in requests.get(f"{API}/stickers", headers=h()).json()}
        assert lst[a["id"]]["pack"] == "TEST_Pasta" and lst[b["id"]]["pack"] == "TEST_Pasta"
        for bad in ({"ids": [a["id"]], "pack": ""}, {"ids": [a["id"]], "pack": "   "}, {"ids": [], "pack": "x"}, {"ids": [a["id"]], "pack": "x" * 41}):
            assert requests.post(f"{API}/stickers/move", headers=h(), json=bad).status_code == 422, bad
        assert requests.post(f"{API}/stickers/move", json={"ids": [a["id"]], "pack": "x"}).status_code == 401

    def test_send_increments_use_count(self):
        cid = sim()
        s = add_sticker()
        for _ in range(2):
            assert requests.post(f"{API}/conversations/{cid}/sticker", headers=h(), json={"sticker_id": s["id"]}).status_code == 200
        lst = {x["id"]: x for x in requests.get(f"{API}/stickers", headers=h()).json()}
        assert lst[s["id"]]["use_count"] == 2


# Banner caption
class TestBannerCaption:
    def test_caption_is_message_text(self):
        cid = sim()
        b = add_banner()
        r = requests.post(f"{API}/banners/{b['id']}/send", headers=h(), json={"conversation_ids": [cid], "phones": [], "caption": "  TEST_legenda promo  "})
        assert r.status_code == 200, r.text
        mid = r.json()["sent"][0]["message_id"]
        m = [x for x in requests.get(f"{API}/conversations/{cid}/messages", headers=h()).json() if x["id"] == mid][0]
        assert m["text"] == "TEST_legenda promo" and m["attachment"]["file_id"] == b["image"]["file_id"]
        too_long = requests.post(f"{API}/banners/{b['id']}/send", headers=h(), json={"conversation_ids": [cid], "caption": "x" * 1001})
        assert too_long.status_code == 422


# Audience + broadcast
class TestAudienceBroadcast:
    @pytest.fixture(scope="class")
    def audience_data(self):
        late, soon, today, far, resched_in, resched_out, nojid, grp = (sim(f"TEST_Aud{i}", jid=(i != 6)) for i in range(8))
        due(late, TODAY - timedelta(days=3))
        due(soon, TODAY + timedelta(days=5))
        due(today, TODAY)
        due(far, TODAY + timedelta(days=10))
        due(resched_in, TODAY - timedelta(days=2))
        assert requests.post(f"{API}/conversations/{resched_in}/billing/reschedule", headers=h(), json={"date": (TODAY + timedelta(days=4)).isoformat()}).status_code == 200
        due(resched_out, TODAY - timedelta(days=2))
        assert requests.post(f"{API}/conversations/{resched_out}/billing/reschedule", headers=h(), json={"date": (TODAY + timedelta(days=9)).isoformat()}).status_code == 200
        due(nojid, TODAY - timedelta(days=1))
        due(grp, TODAY - timedelta(days=1))
        mdb.conversations.update_one({"_id": grp}, {"$set": {"is_group": True}})
        return {"in": {late: "late", soon: "on_time", today: "on_time", resched_in: "rescheduled"}, "out": [far, resched_out, nojid, grp]}

    def test_audience(self, audience_data):
        r = requests.get(f"{API}/banners/audience", headers=h("MEMBER"))
        assert r.status_code == 200, r.text
        d = r.json()
        items = {x["id"]: x for x in d["items"]}
        assert d["count"] == len(d["items"])
        for cid, status in audience_data["in"].items():
            assert cid in items and items[cid]["status"] == status, (cid, items.get(cid))
        for cid in audience_data["out"]:
            assert cid not in items
        late = [c for c, s in audience_data["in"].items() if s == "late"][0]
        assert items[late]["date"] == (TODAY - timedelta(days=3)).isoformat()
        assert requests.get(f"{API}/banners/audience").status_code == 401

    def test_broadcast_not_paired(self, audience_data):
        b = add_banner()
        r = requests.post(f"{API}/banners/{b['id']}/broadcast", headers=h(), json={"caption": "x"})
        assert r.status_code == 400 and "Conecte o WhatsApp" in r.json()["detail"]
        assert requests.post(f"{API}/banners/nope/broadcast", headers=h(), json={}).status_code == 404

    def test_broadcast_scheduling_paired(self, audience_data):
        b = add_banner()
        prev = mdb.wa_connection.find_one({"_id": "singleton"}, {"paired": 1}).get("paired")
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
        try:
            aud = requests.get(f"{API}/banners/audience", headers=h()).json()
            r = requests.post(f"{API}/banners/{b['id']}/broadcast", headers=h(), json={"caption": "TEST_massa"})
        finally:
            mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": prev}})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["queued"] == aud["count"]
        jobs = list(mdb.wa_outbox.find({"conversation_id": {"$in": list(audience_data["in"])}, "attachment.file_id": b["image"]["file_id"]}).sort("created_at", 1))
        assert len(jobs) == len(audience_data["in"])
        ts = [datetime.fromisoformat(j["created_at"]) for j in jobs]
        gaps = [(ts[i + 1] - ts[i]).total_seconds() for i in range(len(ts) - 1)]
        assert all(5 <= g <= 10.01 for g in gaps), gaps
        assert all(j["status"] == "queued" and j["caption"].endswith("TEST_massa") for j in jobs)
        assert 0 <= d["eta_seconds"] <= 10 * len(jobs) + 2
        m = mdb.messages.find_one({"_id": jobs[0]["message_id"]})
        assert m["text"] == "TEST_massa" and m["delivery"] == "queued" and m.get("broadcast") is True
        # cleanup queued jobs immediately so nothing could ever be sent
        mdb.wa_outbox.delete_many({"_id": {"$in": [j["_id"] for j in jobs]}})
