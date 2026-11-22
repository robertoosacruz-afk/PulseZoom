# Iteration 33: broadcast report endpoint + WhatsApp reconnecting status
import json, os
from datetime import datetime, timedelta, timezone
import pytest, requests
from dotenv import dotenv_values, load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
H = {"Authorization": f"Bearer {TOK['ADMIN_TOKEN']}"}
SEED = json.load(open("/tmp/iter33_seed.json"))  # from tests/_ui_seed_iter33.py


# ---- Broadcast report
class TestBroadcastReport:
    def test_unknown_404(self):
        r = requests.get(f"{BASE_URL}/api/broadcasts/nope_xyz/report", headers=H)
        assert r.status_code == 404

    def test_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/broadcasts/{SEED['bid']}/report")
        assert r.status_code in (401, 403)

    def test_report_shape_and_statuses(self):
        r = requests.get(f"{BASE_URL}/api/broadcasts/{SEED['bid']}/report", headers=H)
        assert r.status_code == 200
        d = r.json()
        assert d["banner_title"] == "TEST_I33 Banner Promo"
        assert d["total"] == 9
        assert len(d["items"]) == 9
        got = {i["conversation_id"]: i["status"] for i in d["items"]}
        assert got == SEED["expected"]
        assert d["counts"] == {"pending": 2, "paused": 1, "cancelled": 1, "failed": 1, "read": 1, "delivered": 1, "sent": 2}
        for i in d["items"]:
            assert i["name"].startswith("TEST_I33 Cliente")
            assert i["phone"].startswith("+55")

    def test_member_can_read(self):
        r = requests.get(f"{BASE_URL}/api/broadcasts/{SEED['bid']}/report", headers={"Authorization": f"Bearer {TOK['MEMBER_TOKEN']}"})
        assert r.status_code == 200

    def test_listed_in_broadcasts(self):
        r = requests.get(f"{BASE_URL}/api/broadcasts", headers=H)
        assert r.status_code == 200
        row = next((b for b in r.json() if b["id"] == SEED["bid"]), None)
        assert row and row["status"] == "done"


# ---- WhatsApp connection reconnecting state (restores singleton exactly)
@pytest.fixture
def wa_restore():
    orig = mdb.wa_connection.find_one({"_id": "singleton"})
    yield
    if orig is None:
        mdb.wa_connection.delete_one({"_id": "singleton"})
    else:
        mdb.wa_connection.replace_one({"_id": "singleton"}, orig)
    assert mdb.wa_connection.find_one({"_id": "singleton"}) == orig


def _status(**fields):
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": fields}, upsert=True)
    r = requests.get(f"{BASE_URL}/api/whatsapp/connection", headers=H)
    assert r.status_code == 200
    return r.json()


class TestWaReconnecting:
    def test_states(self, wa_restore):
        now = datetime.now(timezone.utc)
        assert _status(paired=True, status="connecting", heartbeat_at=now.isoformat())["status"] == "reconnecting"
        assert _status(paired=True, status="connected", heartbeat_at=(now - timedelta(seconds=120)).isoformat())["status"] == "reconnecting"
        d = _status(paired=True, status="connected", heartbeat_at=datetime.now(timezone.utc).isoformat())
        assert d["status"] == "connected" and d["qr_image"] is None
        assert _status(paired=True, status="connected", heartbeat_at=None)["status"] == "reconnecting"
        assert _status(paired=False, status="disconnected")["status"] == "disconnected"
