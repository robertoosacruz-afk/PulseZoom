# Iteration 23: per-client due dates (billing) + delivery/read ticks via WhatsApp receipts
import asyncio
import os
import random
import sys
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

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
TODAY = datetime.now(ZoneInfo("America/Sao_Paulo")).date()
CONVS, PKS = [], []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def sim(name):
    phone = f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": name, "customer_phone": phone})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    pk = mdb.conversations.find_one({"_id": cid})["phone_key"]
    PKS.append(pk)
    return cid, pk


def billing(cid):
    r = requests.get(f"{API}/conversations/{cid}", headers=h())
    assert r.status_code == 200
    return r.json()["billing"]


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        if pk:
            mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}})


# --- billing CRUD + status ---
class TestBilling:
    def test_auth_required(self):
        cid, _ = sim("TEST_Bill23 Auth")
        assert requests.put(f"{API}/conversations/{cid}/billing", json={"due_date": "2030-01-31"}).status_code in (401, 403)

    def test_unset_is_null_in_list_and_detail(self):
        cid, _ = sim("TEST_Bill23 Null")
        assert billing(cid) is None
        lst = requests.get(f"{API}/conversations", headers=h()).json()
        row = next(c for c in lst if c["id"] == cid)
        assert "billing" in row and row["billing"] is None

    def test_set_on_time_and_month_rollover(self):
        cid, pk = sim("TEST_Bill23 Ciclo")
        r = requests.put(f"{API}/conversations/{cid}/billing", headers=h("MEMBER"), json={"due_date": "2030-01-31"})
        assert r.status_code == 200, r.text
        b = r.json()["billing"]
        assert b["due_date"] == "2030-01-31" and b["next_due"] == "2030-01-31" and b["rescheduled_to"] is None
        assert b["status"] == "on_time" and b["shown_date"] == "2030-01-31"
        assert mdb.contacts.find_one({"phone_key": pk})["billing"]["due_date"] == "2030-01-31"
        seq = []
        for _ in range(3):
            r = requests.post(f"{API}/conversations/{cid}/billing/paid", headers=h())
            assert r.status_code == 200
            seq.append(r.json()["billing"]["next_due"])
        assert seq == ["2030-02-28", "2030-03-31", "2030-04-30"]
        b = billing(cid)
        assert b["due_date"] == "2030-01-31" and b["next_due"] == "2030-04-30" and b["last_paid_at"]
        lst = requests.get(f"{API}/conversations", headers=h()).json()
        assert next(c for c in lst if c["id"] == cid)["billing"]["next_due"] == "2030-04-30"

    def test_december_rollover(self):
        cid, _ = sim("TEST_Bill23 Dez")
        requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": "2030-12-31"})
        assert requests.post(f"{API}/conversations/{cid}/billing/paid", headers=h()).json()["billing"]["next_due"] == "2031-01-31"

    def test_late_then_reschedule_then_paid(self):
        cid, _ = sim("TEST_Bill23 Atraso")
        past = (TODAY - timedelta(days=5)).isoformat()
        b = requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": past}).json()["billing"]
        assert b["status"] == "late" and b["shown_date"] == past
        # reschedule to today -> still rescheduled (today <= date)
        r = requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=h(), json={"date": TODAY.isoformat()})
        assert r.status_code == 200
        b = r.json()["billing"]
        assert b["status"] == "rescheduled" and b["shown_date"] == TODAY.isoformat()
        assert b["due_date"] == past and b["next_due"] == past and b["rescheduled_to"] == TODAY.isoformat()
        # reschedule to the past -> rejected
        y = (TODAY - timedelta(days=1)).isoformat()
        r = requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=h(), json={"date": y})
        assert r.status_code == 400
        # paid clears rescheduled_to, keeps due_date
        b = requests.post(f"{API}/conversations/{cid}/billing/paid", headers=h()).json()["billing"]
        assert b["rescheduled_to"] is None and b["due_date"] == past
        assert b["next_due"] > past

    def test_manual_edit_resets_cycle_and_clear(self):
        cid, pk = sim("TEST_Bill23 Edit")
        requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": "2030-05-10"})
        requests.post(f"{API}/conversations/{cid}/billing/paid", headers=h())
        requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=h(), json={"date": "2030-07-01"})
        b = requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": "2030-08-15"}).json()["billing"]
        assert b == {**b, "due_date": "2030-08-15", "next_due": "2030-08-15", "rescheduled_to": None, "status": "on_time"}
        r = requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": None})
        assert r.status_code == 200 and r.json()["billing"] is None
        assert billing(cid) is None

    def test_errors(self):
        cid, _ = sim("TEST_Bill23 Err")
        assert requests.post(f"{API}/conversations/{cid}/billing/paid", headers=h()).status_code == 400
        assert requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=h(), json={"date": "2030-01-01"}).status_code == 400
        assert requests.put(f"{API}/conversations/nope-{uuid.uuid4()}/billing", headers=h(), json={"due_date": "2030-01-01"}).status_code == 404
        assert requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": "2030-13-01"}).status_code == 422
        assert requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=h(), json={}).status_code == 422

    def test_group_400(self):
        gid = f"TEST_grp23_{uuid.uuid4().hex[:8]}"
        mdb.conversations.insert_one({"_id": gid, "customer_name": "TEST_Grupo23", "is_group": True, "status": "open",
                                      "customer_phone": "", "phone_key": None, "created_at": "2026-01-01T00:00:00+00:00",
                                      "updated_at": "2026-01-01T00:00:00+00:00", "tags": []})
        CONVS.append(gid)
        assert requests.put(f"{API}/conversations/{gid}/billing", headers=h(), json={"due_date": "2030-01-01"}).status_code == 400

    def test_shared_by_phone_key_and_conv_without_phone(self):
        cid, pk = sim("TEST_Bill23 Shared")
        other = f"TEST_conv23_{uuid.uuid4().hex[:8]}"
        base = {"customer_name": "TEST_Bill23 Shared2", "is_group": False, "status": "open", "customer_phone": "",
                "created_at": "2026-01-01T00:00:00+00:00", "updated_at": "2026-01-01T00:00:00+00:00", "tags": []}
        mdb.conversations.insert_one({"_id": other, **base, "phone_key": pk})
        CONVS.append(other)
        requests.put(f"{API}/conversations/{cid}/billing", headers=h(), json={"due_date": "2030-03-03"})
        assert billing(other)["due_date"] == "2030-03-03"
        nophone = f"TEST_conv23_{uuid.uuid4().hex[:8]}"
        mdb.conversations.insert_one({"_id": nophone, **base, "phone_key": None})
        CONVS.append(nophone)
        r = requests.put(f"{API}/conversations/{nophone}/billing", headers=h(), json={"due_date": "2030-04-04"})
        assert r.status_code == 200
        assert mdb.conversations.find_one({"_id": nophone})["billing"]["due_date"] == "2030-04-04"
        assert billing(nophone)["status"] == "on_time"


# --- receipts: sent -> delivered -> read, never downgrade ---
class TestReceipts:
    def test_receipt_upgrades(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from neonize.proto.Neonize_pb2 import Receipt
        import wa_bridge

        cid, _ = sim("TEST_Tick23")
        wa1, wa2 = f"TESTWA{uuid.uuid4().hex[:10]}", f"TESTWA{uuid.uuid4().hex[:10]}"
        for i, w in enumerate((wa1, wa2)):
            mdb.messages.insert_one({"_id": f"TEST_m23_{w}", "conversation_id": cid, "author": "attendant", "author_name": "QA",
                                     "text": f"tick {i}", "delivery": "sent", "wa_id": w, "created_at": "2026-11-08T10:00:00+00:00"})
        ev = lambda t, ids: SimpleNamespace(Type=t, MessageIDs=ids)

        async def run():
            await wa_bridge.bridge._on_receipt(None, ev(Receipt.DELIVERED, [wa1, wa2]))
            r1 = [mdb.messages.find_one({"wa_id": w})["delivery"] for w in (wa1, wa2)]
            await wa_bridge.bridge._on_receipt(None, ev(Receipt.READ, [wa1]))
            await wa_bridge.bridge._on_receipt(None, ev(Receipt.DELIVERED, [wa1]))  # must not downgrade
            await wa_bridge.bridge._on_receipt(None, ev(Receipt.PLAYED, [wa2]))
            await wa_bridge.bridge._on_receipt(None, ev(Receipt.SENDER, [wa2]))  # ignored type
            return r1

        r1 = asyncio.run(run())
        assert r1 == ["delivered", "delivered"]
        assert mdb.messages.find_one({"wa_id": wa1})["delivery"] == "read"
        assert mdb.messages.find_one({"wa_id": wa2})["delivery"] == "read"
        msgs = requests.get(f"{API}/conversations/{cid}/messages", headers=h()).json()
        assert {m["delivery"] for m in msgs if m.get("wa_id") in (wa1, wa2)} == {"read"}
