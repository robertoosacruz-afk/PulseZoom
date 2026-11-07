# Iteration 20: conversation presence (viewing/typing/recording/left) + messages for in-chat search
import os
import time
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
CREATED = []


def h(role):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


@pytest.fixture(scope="module")
def conv_id():
    r = requests.post(f"{API}/conversations/simulate", headers=h("ADMIN"),
                      json={"customer_name": "TEST_Presence", "text": "Olá, sou de São Paulo"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED.append(cid)
    for t in ["Preciso de ajuda com AÇÃO judicial", "sao bernardo também", "ok obrigado"]:
        assert requests.post(f"{API}/conversations/simulate", headers=h("ADMIN"),
                             json={"conversation_id": cid, "text": t}).status_code == 200
    yield cid
    for c in CREATED:
        mdb.wa_outbox.delete_many({"conversation_id": c})
        mdb.messages.delete_many({"conversation_id": c})
        mdb.presence.delete_many({"conv_id": c})
        mdb.conversations.delete_one({"_id": c})


def pres(role, cid):
    r = requests.get(f"{API}/conversations/{cid}/presence", headers=h(role))
    assert r.status_code == 200, r.text
    return r.json()


# Presence: auth
def test_presence_requires_auth(conv_id):
    assert requests.get(f"{API}/conversations/{conv_id}/presence").status_code == 401
    assert requests.post(f"{API}/conversations/{conv_id}/presence", json={"state": "viewing"}).status_code == 401


# Presence: invalid state
def test_presence_invalid_state(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("ADMIN"), json={"state": "dancing"})
    assert r.status_code == 422


# Presence: viewing visible to other, not to self
def test_viewing_visible_to_other_only(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("ADMIN"), json={"state": "viewing"})
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert pres("ADMIN", conv_id) == [] or all(p["state"] for p in pres("ADMIN", conv_id))
    self_list = pres("ADMIN", conv_id)
    mem_list = pres("MEMBER", conv_id)
    assert len(mem_list) == 1
    assert mem_list[0]["state"] == "viewing"
    assert isinstance(mem_list[0]["name"], str) and mem_list[0]["name"]
    assert mem_list[0]["user_id"] not in [p["user_id"] for p in self_list]


# Presence: typing / recording transitions + left removes
def test_typing_recording_left(conv_id):
    requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"), json={"state": "typing"})
    a = pres("ADMIN", conv_id)
    assert len(a) == 1 and a[0]["state"] == "typing"
    requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"), json={"state": "recording"})
    assert pres("ADMIN", conv_id)[0]["state"] == "recording"
    r = requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"), json={"state": "left"})
    assert r.status_code == 200
    assert pres("ADMIN", conv_id) == []
    # idempotent left
    assert requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"),
                         json={"state": "left"}).status_code == 200


# Presence: typing expires ~7s
def test_typing_expires(conv_id):
    requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"), json={"state": "typing"})
    assert pres("ADMIN", conv_id)[0]["state"] == "typing"
    time.sleep(8)
    assert pres("ADMIN", conv_id) == []


# Presence: viewing TTL ~35s (still present at 10s)
def test_viewing_ttl_stored(conv_id):
    requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"), json={"state": "viewing"})
    doc = mdb.presence.find_one({"conv_id": conv_id, "state": "viewing", "name": {"$exists": True},
                                 "user_id": {"$ne": None}})
    assert doc is not None
    from datetime import datetime, timezone
    exp = doc["expire_at"].replace(tzinfo=timezone.utc)
    delta = (exp - datetime.now(timezone.utc)).total_seconds()
    assert 25 < delta <= 36, delta
    requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("MEMBER"), json={"state": "left"})
    requests.post(f"{API}/conversations/{conv_id}/presence", headers=h("ADMIN"), json={"state": "left"})


# Presence: TTL index exists
def test_ttl_index():
    idx = mdb.presence.index_information()
    assert "presence_ttl" in idx and idx["presence_ttl"].get("expireAfterSeconds") == 0


# Messages: accented messages returned for client-side search
def test_messages_for_search(conv_id):
    r = requests.get(f"{API}/conversations/{conv_id}/messages", headers=h("MEMBER"))
    assert r.status_code == 200
    texts = [m["text"] for m in r.json()]
    assert any("São" in t for t in texts) and any("AÇÃO" in t for t in texts)
