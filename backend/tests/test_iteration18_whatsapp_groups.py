# Iteration 18: WhatsApp groups - ingest (no auto-reply / no distribution), Grupos tab filter, sending in groups
import copy
import json
import os
import subprocess
import uuid
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv, dotenv_values
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
GJID = f"1203630{uuid.uuid4().int % 10**11:011d}@g.us"
CREATED = []


def ingest(**kw):
    code = ("import asyncio,sys,json;sys.path.insert(0,'.');from automation import ingest_customer_message as i, Inbound;"
            f"print(json.dumps(asyncio.run(i(Inbound(**{json.dumps(kw)})))))")
    out = subprocess.run(["python", "-c", code], cwd="/app/backend", capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout.strip().splitlines()[-1])


@pytest.fixture(scope="module")
def s():
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {TOK['ADMIN_TOKEN']}"})
    orig = x.get(f"{API}/settings").json()
    closed = copy.deepcopy(orig)
    closed["business_hours"]["enabled"] = True
    for d in closed["business_hours"]["days"]:
        d["open"] = False
    closed["distribution"]["enabled"] = True
    assert x.put(f"{API}/settings", json=closed).status_code == 200
    yield x
    x.put(f"{API}/settings", json=orig)
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
    for cid in CREATED:
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})


def test_group_ingest_no_autoreply_no_assign(s):
    cid, reply = ingest(text="oi grupo", jid=GJID, wa_id=f"TEST_g1_{GJID}", group_name="TEST Grupo Suporte", sender_name="Maria")
    assert cid and reply is None
    CREATED.append(cid)
    conv = s.get(f"{API}/conversations/{cid}").json()
    assert conv["is_group"] is True
    assert conv["assigned_to"] is None
    assert conv["customer_name"] == "TEST Grupo Suporte"
    assert conv["last_message"] == "Maria: oi grupo"
    msgs = s.get(f"{API}/conversations/{cid}/messages").json()
    assert len(msgs) == 1 and msgs[0]["author_name"] == "Maria" and msgs[0]["author"] == "customer"
    assert not any(m["author"] == "bot" for m in msgs)


def test_same_jid_appends_rename_and_dedupe(s):
    cid = CREATED[0]
    c2, r2 = ingest(text="tudo bem?", jid=GJID, wa_id=f"TEST_g2_{GJID}", group_name="TEST Grupo Renomeado", sender_name="João")
    assert c2 == cid and r2 is None
    dup = ingest(text="dup", jid=GJID, wa_id=f"TEST_g2_{GJID}", group_name="TEST Grupo Renomeado", sender_name="João")
    assert dup == ["", None]
    conv = s.get(f"{API}/conversations/{cid}").json()
    assert conv["customer_name"] == "TEST Grupo Renomeado"
    assert conv["last_message"] == "João: tudo bem?"
    assert conv["assigned_to"] is None
    msgs = s.get(f"{API}/conversations/{cid}/messages").json()
    assert [m["author_name"] for m in msgs] == ["Maria", "João"]


def test_groups_filter(s):
    cid = CREATED[0]
    g = s.get(f"{API}/conversations", params={"assigned": "groups"}).json()
    assert cid in [c["id"] for c in g] and all(c.get("is_group") for c in g)
    for assigned in ["all", "me", "unassigned", None]:
        for status in ["all", "open", "in_progress", "pending", "resolved"]:
            p = {"status": status}
            if assigned:
                p["assigned"] = assigned
            r = s.get(f"{API}/conversations", params=p).json()
            assert not any(c.get("is_group") for c in r), (assigned, status)
    # search also excludes groups outside the groups tab
    r = s.get(f"{API}/conversations", params={"search": "TEST Grupo Renomeado"}).json()
    assert cid not in [c["id"] for c in r]


def test_individual_still_autoreplies_and_distributes(s):
    r = s.post(f"{API}/conversations/simulate", json={"text": "oi", "customer_name": "TEST_Indiv18"})
    assert r.status_code == 200
    d = r.json()
    CREATED.append(d["conversation_id"])
    assert d["auto_reply"]
    assert d["assigned_to_name"]
    conv = s.get(f"{API}/conversations/{d['conversation_id']}").json()
    assert conv.get("is_group") is not True and conv["assigned_to"]


def test_send_in_group_unpaired_and_paired(s):
    cid = CREATED[0]
    r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST resposta grupo", "kind": "message"})
    assert r.status_code == 200, r.text
    assert r.json()["author"] == "attendant"
    mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
    try:
        r = s.post(f"{API}/conversations/{cid}/messages", json={"text": "TEST resposta grupo 2", "kind": "message"})
        assert r.status_code == 200 and r.json()["delivery"] == "queued"
        job = mdb.wa_outbox.find_one({"conversation_id": cid})
        assert job and GJID in json.dumps(job, default=str)
    finally:
        mdb.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
    conv = s.get(f"{API}/conversations/{cid}").json()
    print("group after reply: assigned_to=", conv.get("assigned_to"), "status=", conv.get("status"))
    assert conv["is_group"] is True
    g = s.get(f"{API}/conversations", params={"assigned": "groups"}).json()
    assert cid in [c["id"] for c in g]
