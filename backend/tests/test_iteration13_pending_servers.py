# Iteration 13: Pendências status (required note) + Servidores CRUD
import os
import re
import uuid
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
CREATED_SERVERS = []


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.cookies.set("session_token", QA_TOKEN)
    yield x
    for sid in CREATED_SERVERS:
        x.delete(f"{API}/servers/{sid}")
    for cid in CREATED_CONVS:
        mdb.conversations.delete_one({"_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})


@pytest.fixture(scope="module")
def conv(s):
    phone = "55119" + str(uuid.uuid4().int)[:8]
    r = s.post(f"{API}/conversations/simulate", json={"customer_name": "TEST_Pend", "customer_phone": phone, "text": "oi teste"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    return cid


# --- Pending status ---
class TestPending:
    def test_pending_without_note_422(self, s, conv):
        r = s.post(f"{API}/conversations/{conv}/status", json={"status": "pending"})
        assert r.status_code == 422
        r = s.post(f"{API}/conversations/{conv}/status", json={"status": "pending", "note": "  ab "})
        assert r.status_code == 422
        assert s.get(f"{API}/conversations/{conv}").json()["status"] != "pending"

    def test_pending_with_note(self, s, conv):
        r = s.post(f"{API}/conversations/{conv}/status", json={"status": "pending", "note": "TEST_aguardando servidor"})
        assert r.status_code == 200, r.text
        c = s.get(f"{API}/conversations/{conv}").json()
        c = c.get("conversation", c)
        assert c["status"] == "pending"
        assert c["pending_note"] == "TEST_aguardando servidor"
        assert c.get("pending_by_name")
        msgs = list(mdb.messages.find({"conversation_id": conv, "author": "note"}))
        assert any(m.get("text", "").startswith("Pendência: TEST_aguardando") for m in msgs)

    def test_list_filter_pending(self, s, conv):
        lst = s.get(f"{API}/conversations", params={"status": "pending"}).json()
        assert all(c["status"] == "pending" for c in lst)
        assert conv in [c["id"] for c in lst]
        lst2 = s.get(f"{API}/conversations", params={"status": "in_progress"}).json()
        assert conv not in [c["id"] for c in lst2]

    def test_metrics_pending(self, s):
        m = s.get(f"{API}/metrics/overview").json()
        assert "pending" in m and isinstance(m["pending"], int) and m["pending"] >= 1

    def test_resume_clears_note(self, s, conv):
        r = s.post(f"{API}/conversations/{conv}/status", json={"status": "in_progress"})
        assert r.status_code == 200
        c = s.get(f"{API}/conversations/{conv}").json()
        c = c.get("conversation", c)
        assert c["status"] == "in_progress"
        assert "pending_note" not in c and "pending_by_name" not in c

    def test_invalid_status_422(self, s, conv):
        assert s.post(f"{API}/conversations/{conv}/status", json={"status": "bogus"}).status_code == 422


# --- Servers CRUD ---
class TestServers:
    def test_auth_required(self):
        for m, u in [("get", "/servers"), ("post", "/servers"), ("put", "/servers/x"), ("delete", "/servers/x")]:
            r = getattr(requests, m)(f"{API}{u}", json={"name": "x"})
            assert r.status_code == 401, (m, r.status_code)

    def test_empty_name_422(self, s):
        assert s.post(f"{API}/servers", json={"name": ""}).status_code == 422
        assert s.post(f"{API}/servers", json={}).status_code == 422

    def test_crud(self, s):
        payload = {"name": "TEST_Srv Alpha", "panel_url": "https://painel.x", "dns1": "http://d1", "dns2": "http://d2",
                   "apk_url": "https://apk", "ntdown": "123", "downloader": "456"}
        r = s.post(f"{API}/servers", json=payload)
        assert r.status_code == 200, r.text
        d = r.json(); sid = d["id"]; CREATED_SERVERS.append(sid)
        assert "_id" not in d
        for k, v in payload.items():
            assert d[k] == v
        lst = s.get(f"{API}/servers").json()
        got = next(x for x in lst if x["id"] == sid)
        assert got["dns2"] == "http://d2"
        r = s.put(f"{API}/servers/{sid}", json={**payload, "name": "TEST_Srv Beta", "ntdown": "999"})
        assert r.status_code == 200 and r.json()["name"] == "TEST_Srv Beta"
        got = next(x for x in s.get(f"{API}/servers").json() if x["id"] == sid)
        assert got["ntdown"] == "999" and got["panel_url"] == "https://painel.x"
        assert s.put(f"{API}/servers/{sid}", json={"name": ""}).status_code == 422
        assert s.delete(f"{API}/servers/{sid}").status_code == 200
        assert sid not in [x["id"] for x in s.get(f"{API}/servers").json()]
        assert s.delete(f"{API}/servers/{sid}").status_code == 404
        assert s.put(f"{API}/servers/{sid}", json=payload).status_code == 404
