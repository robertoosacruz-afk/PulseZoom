# Iteration 32: contacts client_type 'IPTV + P2P' + points, 409 detail, conversation_id link,
# conversation status-counts, conversation media gallery tabs
import io
import os
import random

import pytest
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image

load_dotenv("/app/frontend/.env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
TOKEN = dotenv_values("/tmp/qa_tokens.env")["ADMIN_TOKEN"]


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {TOKEN}"})
    if x.get(f"{API}/contacts?limit=1").status_code != 200:
        pytest.skip("auth failed")
    return x


@pytest.fixture(scope="module")
def created():
    data = {"contacts": [], "convs": []}
    yield data
    x = requests.Session(); x.headers.update({"Authorization": f"Bearer {TOKEN}"})
    for cid in data["contacts"]:
        x.delete(f"{API}/contacts/{cid}")
    from pymongo import MongoClient
    load_dotenv("/app/backend/.env")
    mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    for cv in data["convs"]:
        mdb.messages.delete_many({"conversation_id": cv}); mdb.wa_outbox.delete_many({"conversation_id": cv})
        mdb.conversations.delete_one({"_id": cv})


def rphone():
    return f"+55 31 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"


def sim(s, created, name="TEST_I32", phone=None):
    r = s.post(f"{API}/conversations/simulate", json={"text": "TEST_oi", "customer_name": name, "customer_phone": phone or rphone()})
    assert r.status_code == 200, r.text
    created["convs"].append(r.json()["conversation_id"])
    return r.json()["conversation_id"]


# --- contacts: client type + points
class TestContactTypePoints:
    def test_create_iptv_p2p_points_and_filter(self, s, created):
        r = s.post(f"{API}/contacts", json={"name": "TEST_I32 combo", "phone": rphone(), "client_type": "IPTV + P2P", "points": 2})
        assert r.status_code == 200, r.text
        c = r.json(); created["contacts"].append(c["id"])
        assert c["client_type"] == "IPTV + P2P" and c["points"] == 2
        lst = s.get(f"{API}/contacts", params={"client_type": "IPTV + P2P", "search": "TEST_I32 combo"}).json()
        assert any(i["id"] == c["id"] for i in lst["items"])
        assert all(i["client_type"] == "IPTV + P2P" for i in lst["items"])
        # PUT changes type + points
        body = {"name": "TEST_I32 combo", "phone": c["phone"], "client_type": "P2P", "points": 0}
        u = s.put(f"{API}/contacts/{c['id']}", json=body)
        assert u.status_code == 200 and u.json()["points"] == 0 and u.json()["client_type"] == "P2P"
        body["points"] = None
        assert s.put(f"{API}/contacts/{c['id']}", json=body).json()["points"] is None

    @pytest.mark.parametrize("pts", [1000, -1])
    def test_points_out_of_range(self, s, pts):
        r = s.post(f"{API}/contacts", json={"name": "TEST_I32 bad", "phone": rphone(), "points": pts})
        assert r.status_code == 422

    def test_points_999_ok_invalid_type(self, s, created):
        r = s.post(f"{API}/contacts", json={"name": "TEST_I32 999", "phone": rphone(), "client_type": "IPTV", "points": 999})
        assert r.status_code == 200; created["contacts"].append(r.json()["id"])
        assert s.post(f"{API}/contacts", json={"name": "TEST_I32 x", "phone": rphone(), "client_type": "OTT"}).status_code == 422


# --- contacts: 409 detail + conversation link
class TestContactDuplicateAndLink:
    def test_duplicate_409_detail(self, s, created):
        ph = rphone()
        a = s.post(f"{API}/contacts", json={"name": ph, "phone": ph}).json(); created["contacts"].append(a["id"])
        digits = "".join(ch for ch in ph if ch.isdigit())
        r = s.post(f"{API}/contacts", json={"name": "TEST_I32 novo", "phone": digits})
        assert r.status_code == 409
        d = r.json()["detail"]
        assert d["contact_id"] == a["id"] and d["name"] == ph and "message" in d

    def test_post_and_put_with_conversation_id(self, s, created):
        cv = sim(s, created, name="TEST_I32 conv", phone="")
        ph = rphone()
        r = s.post(f"{API}/contacts", params={"conversation_id": cv}, json={"name": "TEST_I32 Linked", "phone": ph})
        assert r.status_code == 200; cid = r.json()["id"]; created["contacts"].append(cid)
        assert s.get(f"{API}/conversations/{cv}").json()["customer_name"] == "TEST_I32 Linked"
        u = s.put(f"{API}/contacts/{cid}", params={"conversation_id": cv}, json={"name": "TEST_I32 Renamed", "phone": ph})
        assert u.status_code == 200 and u.json()["name"] == "TEST_I32 Renamed"
        assert s.get(f"{API}/conversations/{cv}").json()["customer_name"] == "TEST_I32 Renamed"
        # no duplicate contacts with that phone
        lst = s.get(f"{API}/contacts", params={"search": ph[-9:]}).json()["items"]
        assert len([i for i in lst if i["id"] == cid]) == 1 and len(lst) == 1


# --- status counts
class TestStatusCounts:
    def test_counts_match_lists(self, s, created):
        cv = sim(s, created, name="TEST_I32 counts")
        before = s.get(f"{API}/conversations/status-counts", params={"assigned": "all"}).json()
        assert set(before) >= {"open", "in_progress", "pending", "resolved"}
        for st in ("open", "in_progress", "pending", "resolved"):
            n = len(s.get(f"{API}/conversations", params={"assigned": "all", "status": st}).json())
            assert n == before[st], (st, n, before[st])
        cur = s.get(f"{API}/conversations/{cv}").json()["status"]
        assert s.post(f"{API}/conversations/{cv}/status", json={"status": "pending", "note": "TEST_pend"}).status_code == 200
        after = s.get(f"{API}/conversations/status-counts", params={"assigned": "all"}).json()
        assert after["pending"] == before["pending"] + (0 if cur == "pending" else 1)
        assert after[cur] == before[cur] - (0 if cur == "pending" else 1)

    def test_counts_respect_search(self, s, created):
        tag = f"TEST_I32srch{random.randint(10000, 99999)}"
        sim(s, created, name=tag)
        c = s.get(f"{API}/conversations/status-counts", params={"assigned": "all", "search": tag}).json()
        assert sum(c.values()) == 1

    def test_counts_need_auth(self):
        assert requests.get(f"{API}/conversations/status-counts").status_code in (401, 403)


# --- media gallery
class TestMediaGallery:
    def test_tabs(self, s, created):
        cv = sim(s, created, name="TEST_I32 gallery")
        b = io.BytesIO(); Image.new("RGB", (60, 40), "red").save(b, "PNG")
        img = s.post(f"{API}/conversations/{cv}/attachments", files={"file": ("f.png", b.getvalue(), "image/png")}).json()
        img2 = s.post(f"{API}/conversations/{cv}/attachments", files={"file": ("g.png", b.getvalue(), "image/png")}).json()
        pdf = s.post(f"{API}/conversations/{cv}/attachments",
                     files={"file": ("d.pdf", b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF", "application/pdf")}).json()
        txt = s.post(f"{API}/conversations/{cv}/attachments", files={"file": ("n.txt", b"hello", "text/plain")}).json()
        assert all("id" in m for m in (img, img2, pdf, txt)), (img, pdf, txt)
        d = s.delete(f"{API}/messages/{img2['id']}")
        assert d.status_code == 200, d.text
        photos = s.get(f"{API}/conversations/{cv}/media", params={"tab": "photos"}).json()
        pdfs = s.get(f"{API}/conversations/{cv}/media", params={"tab": "pdfs"}).json()
        files = s.get(f"{API}/conversations/{cv}/media", params={"tab": "files"}).json()
        assert [m["id"] for m in photos] == [img["id"]]
        assert [m["id"] for m in pdfs] == [pdf["id"]]
        assert [m["id"] for m in files] == [txt["id"]]
        assert "_id" not in photos[0] and photos[0]["attachment"]["file_id"]
        assert s.get(f"{API}/conversations/{cv}/media", params={"tab": "bogus"}).status_code == 422
        assert s.get(f"{API}/conversations/nope-xyz/media").status_code == 404
