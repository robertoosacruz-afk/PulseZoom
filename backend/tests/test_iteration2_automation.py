# Iteration 2: WhatsApp QR, settings, availability, auto-distribution, business hours, attachments, regression
import re
import os
import time
import uuid
import pytest
import requests
from datetime import datetime, timezone
from pathlib import Path
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201"
    "5e7d3e1c0000000049454e44ae426082")
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"

CREATED_CONVS, CREATED_USERS, CREATED_FILES = [], [], []


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.cookies.set("session_token", re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", Path("/app/memory/test_credentials.md").read_text(), re.S).group(1).strip())
    return sess


@pytest.fixture(scope="module", autouse=True)
def restore(s):
    orig = s.get(f"{API}/settings").json()
    me_avail = s.get(f"{API}/auth/me").json()["available"]
    yield
    s.put(f"{API}/settings", json=orig)
    s.post(f"{API}/me/availability", json={"available": me_avail})
    for cid in CREATED_CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for uid in CREATED_USERS:
        mdb.users.delete_one({"_id": uid})
    for fid in CREATED_FILES:
        mdb.files.delete_one({"_id": fid})


def put_settings(s, **patch):
    cur = s.get(f"{API}/settings").json()
    for k, v in patch.items():
        cur[k] = {**cur[k], **v}
    r = s.put(f"{API}/settings", json=cur)
    assert r.status_code == 200, r.text
    return r.json()


def simulate(s, name=None, text="TEST_ola", conv_id=None):
    body = {"text": text}
    if name:
        body["customer_name"] = name
    if conv_id:
        body["conversation_id"] = conv_id
    r = s.post(f"{API}/conversations/simulate", json=body)
    if r.status_code == 200 and r.json()["conversation_id"] not in CREATED_CONVS:
        CREATED_CONVS.append(r.json()["conversation_id"])
    return r


# --- WhatsApp connection ---
class TestWhatsApp:
    def test_connection_and_qr(self, s):
        r = s.post(f"{API}/whatsapp/start")
        assert r.status_code == 200 and r.json()["ok"] is True
        data = None
        for _ in range(15):
            data = s.get(f"{API}/whatsapp/connection").json()
            if data.get("status") == "waiting_qr" and data.get("qr_image"):
                break
            time.sleep(1)
        assert data["status"] == "waiting_qr", data.get("status")
        assert data["qr_image"].startswith("data:image/png;base64,")

    def test_logout_then_restart(self, s):
        r = s.post(f"{API}/whatsapp/logout")
        assert r.status_code == 200 and r.json()["ok"] is True
        assert s.get(f"{API}/whatsapp/connection").json()["status"] == "disconnected"
        assert s.post(f"{API}/whatsapp/start").status_code == 200
        ok = False
        for _ in range(15):
            d = s.get(f"{API}/whatsapp/connection").json()
            if d["status"] == "waiting_qr" and d.get("qr_image"):
                ok = True
                break
            time.sleep(1)
        assert ok

    def test_unauth(self):
        assert requests.get(f"{API}/whatsapp/connection").status_code == 401


# --- Settings ---
class TestSettings:
    def test_defaults_shape(self, s):
        d = s.get(f"{API}/settings").json()
        assert d["distribution"]["mode"] in ("least_busy", "round_robin")
        assert isinstance(d["distribution"]["enabled"], bool)
        bh = d["business_hours"]
        assert len(bh["days"]) == 7 and [x["day"] for x in bh["days"]] == list(range(7))
        assert bh["timezone"] and bh["message"]
        assert "block" in d["calls"] and d["calls"]["message"]

    def test_validation(self, s):
        cur = s.get(f"{API}/settings").json()
        bad = [
            {**cur, "distribution": {"enabled": True, "mode": "random"}},
            {**cur, "business_hours": {**cur["business_hours"], "message": ""}},
            {**cur, "calls": {"block": True, "message": ""}},
            {**cur, "business_hours": {**cur["business_hours"],
                                       "days": [{**cur["business_hours"]["days"][0], "start": "8h"}]}},
        ]
        for b in bad:
            assert s.put(f"{API}/settings", json=b).status_code == 422

    def test_persist(self, s):
        put_settings(s, distribution={"mode": "round_robin"}, calls={"message": "TEST_no calls"})
        d = s.get(f"{API}/settings").json()
        assert d["distribution"]["mode"] == "round_robin" and d["calls"]["message"] == "TEST_no calls"

    def test_invalid_timezone_rejected_or_safe(self, s):
        cur = s.get(f"{API}/settings").json()
        b = {**cur, "business_hours": {**cur["business_hours"], "enabled": True, "timezone": "Not/AZone"}}
        r = s.put(f"{API}/settings", json=b)
        if r.status_code == 200:
            sim = simulate(s, name=f"TEST_tz_{uuid.uuid4().hex[:4]}")
            put_settings(s, business_hours={"enabled": False, "timezone": "America/Sao_Paulo"})
            assert sim.status_code == 200, f"invalid timezone accepted and breaks inbound: {sim.status_code}"


# --- Availability ---
class TestAvailability:
    def test_toggle(self, s):
        r = s.post(f"{API}/me/availability", json={"available": False})
        assert r.status_code == 200 and r.json()["available"] is False
        assert s.get(f"{API}/auth/me").json()["available"] is False
        assert next(u for u in s.get(f"{API}/team").json() if u["id"] == "test-user")["available"] is False
        r = s.post(f"{API}/me/availability", json={"available": True})
        assert r.json()["available"] is True
        assert s.get(f"{API}/auth/me").json()["available"] is True


# --- Auto distribution ---
class TestDistribution:
    @pytest.fixture(autouse=True, scope="class")
    def users(self):
        now = datetime.now(timezone.utc).isoformat()
        for i, av in enumerate([True, True, False]):
            uid = f"TEST_u{i}_{uuid.uuid4().hex[:6]}"
            mdb.users.insert_one({"_id": uid, "email": f"{uid}@zapflow.test", "name": f"TEST_Agent{i}",
                                  "available": av, "created_at": now})
            CREATED_USERS.append(uid)
        yield

    def available_names(self):
        return [u.get("name") or u.get("email") for u in
                mdb.users.find({"available": {"$ne": False}}).sort("created_at", 1)]

    def test_unavailable_never_picked_round_robin(self, s):
        put_settings(s, distribution={"enabled": True, "mode": "round_robin"})
        names = self.available_names()
        picks = [simulate(s, name=f"TEST_rr_{i}").json()["assigned_to_name"] for i in range(len(names) * 2)]
        assert "TEST_Agent2" not in picks
        assert set(picks) == set(names), (picks, names)
        # cyclic order
        start = names.index(picks[0])
        expected = [names[(start + i) % len(names)] for i in range(len(picks))]
        assert picks == expected, (picks, expected)

    def test_least_busy(self, s):
        put_settings(s, distribution={"enabled": True, "mode": "least_busy"})
        for _ in range(4):
            avail = list(mdb.users.find({"available": {"$ne": False}}))
            loads = {u.get("name") or u.get("email"): mdb.conversations.count_documents(
                {"assigned_to": u["_id"], "status": {"$ne": "resolved"}}) for u in avail}
            picked = simulate(s, name=f"TEST_lb_{uuid.uuid4().hex[:4]}").json()["assigned_to_name"]
            assert picked != "TEST_Agent2"
            assert loads[picked] == min(loads.values()), (picked, loads)

    def test_disabled_unassigned(self, s):
        put_settings(s, distribution={"enabled": False})
        r = simulate(s, name="TEST_noassign").json()
        assert r["assigned_to_name"] is None
        conv = s.get(f"{API}/conversations/{r['conversation_id']}").json()
        assert conv["assigned_to"] is None
        put_settings(s, distribution={"enabled": True, "mode": "least_busy"})


# --- Business hours ---
class TestBusinessHours:
    def test_closed_auto_reply_once(self, s):
        cur = s.get(f"{API}/settings").json()["business_hours"]
        days = [{**d, "open": False} for d in cur["days"]]
        put_settings(s, business_hours={"enabled": True, "days": days, "message": "TEST_fechado"})
        r = simulate(s, name="TEST_bh").json()
        assert r["auto_reply"] == "TEST_fechado"
        cid = r["conversation_id"]
        msgs = s.get(f"{API}/conversations/{cid}/messages").json()
        bots = [m for m in msgs if m["author"] == "bot"]
        assert len(bots) == 1 and bots[0]["text"] == "TEST_fechado"
        r2 = simulate(s, conv_id=cid, text="TEST_again").json()
        assert r2["auto_reply"] is None
        msgs = s.get(f"{API}/conversations/{cid}/messages").json()
        assert len([m for m in msgs if m["author"] == "bot"]) == 1

    def test_open_no_auto_reply(self, s):
        cur = s.get(f"{API}/settings").json()["business_hours"]
        days = [{**d, "open": True, "start": "00:00", "end": "23:59"} for d in cur["days"]]
        put_settings(s, business_hours={"enabled": True, "days": days})
        r = simulate(s, name="TEST_bh_open").json()
        assert r["auto_reply"] is None
        put_settings(s, business_hours={"enabled": False})


# --- Attachments & media ---
class TestAttachments:
    @pytest.fixture(scope="class")
    def conv(self, s):
        return simulate(s, name="TEST_attach").json()["conversation_id"]

    @pytest.mark.parametrize("fname,ctype,data,kind", [
        ("TEST_img.png", "image/png", PNG, "image"),
        ("TEST_doc.pdf", "application/pdf", PDF, "document"),
        ("TEST_v.mp4", "video/mp4", b"\x00\x00\x00\x18ftypmp42", "video"),
        ("TEST_a.ogg", "audio/ogg", b"OggS\x00\x02", "audio"),
    ])
    def test_upload_and_download(self, s, conv, fname, ctype, data, kind):
        r = s.post(f"{API}/conversations/{conv}/attachments", files={"file": (fname, data, ctype)},
                   data={"caption": "TEST_cap"})
        assert r.status_code == 200, r.text
        m = r.json()
        att = m["attachment"]
        CREATED_FILES.append(att["file_id"])
        assert m["delivery"] == "local" and m["text"] == "TEST_cap"
        assert att["kind"] == kind and att["filename"] == fname and att["content_type"] == ctype
        assert att["size"] == len(data)
        g = s.get(f"{API}/media/{att['file_id']}")
        assert g.status_code == 200 and g.content == data
        assert g.headers["content-type"].startswith(ctype)
        assert requests.get(f"{API}/media/{att['file_id']}").status_code == 401

    def test_unknown_media(self, s):
        assert s.get(f"{API}/media/does-not-exist").status_code == 404

    def test_text_and_note(self, s, conv):
        r = s.post(f"{API}/conversations/{conv}/messages", json={"text": "TEST_hi"}).json()
        assert r["delivery"] == "local" and r["author"] == "attendant"
        n = s.post(f"{API}/conversations/{conv}/messages", json={"text": "TEST_note", "kind": "note"}).json()
        assert n["author"] == "note"

    def test_simulate_on_real_conv_400(self, s):
        cid = f"TEST_{uuid.uuid4().hex}"
        mdb.conversations.insert_one({"_id": cid, "customer_name": "TEST_real", "customer_phone": "+55",
                                      "customer_jid": "5511999999999@s.whatsapp.net", "status": "open",
                                      "tags": [], "last_message_at": datetime.now(timezone.utc).isoformat()})
        CREATED_CONVS.append(cid)
        assert simulate(s, conv_id=cid).status_code == 400


# --- Regression ---
class TestRegression:
    def test_quick_tags_status_assign_metrics(self, s):
        q = s.post(f"{API}/quick-replies", json={"shortcut": "TEST_qr", "title": "T", "content": "c"}).json()
        assert any(x["id"] == q["id"] for x in s.get(f"{API}/quick-replies").json())
        assert s.delete(f"{API}/quick-replies/{q['id']}").status_code == 200
        cid = simulate(s, name="TEST_reg").json()["conversation_id"]
        s.post(f"{API}/conversations/{cid}/tags", json={"tag": "TEST_tag"})
        s.post(f"{API}/conversations/{cid}/status", json={"status": "resolved"})
        s.post(f"{API}/conversations/{cid}/assign", json={"user_id": "test-user"})
        c = s.get(f"{API}/conversations/{cid}").json()
        assert "TEST_tag" in c["tags"] and c["status"] == "resolved" and c["assigned_to"] == "test-user"
        m = s.get(f"{API}/metrics/overview").json()
        assert len(m["peak_hours"]) == 24 and m["total"] > 0

    def test_ai_suggest(self, s):
        cid = simulate(s, name="TEST_ai", text="Qual o prazo de entrega?").json()["conversation_id"]
        r = s.post(f"{API}/ai/suggest", json={"conversation_id": cid}, timeout=90)
        assert r.status_code == 200 and len(r.json()["suggestions"]) == 3
