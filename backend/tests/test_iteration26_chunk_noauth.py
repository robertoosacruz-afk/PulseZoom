# Iteration 26: chunk PUT without auth, TTL expiry, claimed uploads, concurrent claim, oversized body, forward of uploaded APK
import os
import random
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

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
CHUNK = 1024 * 1024
CONVS, PKS, UIDS = [], [], []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for uid in UIDS:
        mdb.upload_chunks.delete_many({"upload_id": uid})
        mdb.uploads.delete_one({"_id": uid})
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        mdb.contacts.delete_many({"phone_key": pk, "name": {"$regex": "^TEST_"}})


def new_conv(name):
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={
        "text": "oi", "customer_name": name, "customer_phone": f"+55 21 9{random.randint(1000,9999)}-{random.randint(1000,9999)}"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    return cid


@pytest.fixture(scope="module")
def conv():
    return new_conv("TEST_Chunk26")


def start(size):
    r = requests.post(f"{API}/uploads", headers=h(), json={"filename": "TEST_big.apk", "content_type": "application/vnd.android.package-archive", "size": size})
    assert r.status_code == 200, r.text
    uid = r.json()["upload_id"]
    UIDS.append(uid)
    return uid


def put_noauth(uid, idx, data):
    return requests.put(f"{API}/uploads/{uid}/chunks/{idx}", headers={"Content-Type": "application/octet-stream"}, data=data)


def test_full_flow_chunks_without_auth(conv):
    data = os.urandom(3 * CHUNK + 777)
    uid = start(len(data))
    for i in range(4):
        r = put_noauth(uid, i, data[i * CHUNK:(i + 1) * CHUNK])
        assert r.status_code == 200 and r.json() == {"ok": True}
    r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid})
    assert r.status_code == 200, r.text
    assert r.json()["attachment"]["size"] == len(data)
    assert mdb.upload_chunks.count_documents({"upload_id": uid}) == 0
    # chunk PUT on a claimed/finished upload -> 404
    assert put_noauth(uid, 0, data[:CHUNK]).status_code == 404


def test_expired_upload_404():
    uid = start(100)
    mdb.uploads.update_one({"_id": uid}, {"$set": {"created_at": datetime.now(timezone.utc) - timedelta(hours=7)}})
    assert put_noauth(uid, 0, b"x" * 100).status_code == 404


def test_claimed_upload_chunk_404():
    uid = start(100)
    mdb.uploads.update_one({"_id": uid}, {"$set": {"status": "claimed"}})
    assert put_noauth(uid, 0, b"x" * 100).status_code == 404


def test_oversized_body_400():
    uid = start(CHUNK + 10)
    assert put_noauth(uid, 1, b"x" * (5 * CHUNK)).status_code == 400
    assert put_noauth(uid, 0, b"x" * (CHUNK + 1)).status_code == 400
    assert mdb.upload_chunks.count_documents({"upload_id": uid}) == 0


def test_concurrent_claim_only_one_wins(conv):
    data = os.urandom(CHUNK + 500)
    uid = start(len(data))
    assert put_noauth(uid, 0, data[:CHUNK]).status_code == 200
    assert put_noauth(uid, 1, data[CHUNK:]).status_code == 200
    codes = []

    def go():
        codes.append(requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid}).status_code)
    ts = [threading.Thread(target=go) for _ in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(codes) == [200, 404, 404, 404], codes


def test_forward_uploaded_apk(conv):
    data = os.urandom(CHUNK + 1)
    uid = start(len(data))
    put_noauth(uid, 0, data[:CHUNK]); put_noauth(uid, 1, data[CHUNK:])
    m = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid}).json()
    target = new_conv("TEST_Chunk26Fwd")
    r = requests.post(f"{API}/messages/{m['id']}/forward", headers=h(), json={"conversation_ids": [target]})
    assert r.status_code == 200, r.text
    sent = r.json()["sent"]
    assert len(sent) == 1 and sent[0]["conversation_id"] == target
    fm = mdb.messages.find_one({"_id": sent[0]["message_id"]})
    assert fm["attachment"]["filename"] == "TEST_big.apk" and fm.get("forwarded") is True
