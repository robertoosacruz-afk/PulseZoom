# Iteration 25: chunked uploads (/api/uploads + chunks) for big files, attachments with upload_id, regressions
import io
import os
import random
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
CONVS, PKS = [], []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        mdb.contacts.delete_many({"phone_key": pk, "name": {"$regex": "^TEST_"}})


@pytest.fixture(scope="module")
def conv():
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={
        "text": "oi", "customer_name": "TEST_Chunk", "customer_phone": f"+55 21 9{random.randint(1000,9999)}-{random.randint(1000,9999)}"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    return cid


def start(size, name="test.apk", ctype="application/vnd.android.package-archive", role="ADMIN"):
    return requests.post(f"{API}/uploads", headers=h(role), json={"filename": name, "content_type": ctype, "size": size})


def put(uid, idx, data, role="ADMIN"):
    return requests.put(f"{API}/uploads/{uid}/chunks/{idx}", headers={**h(role), "Content-Type": "application/octet-stream"}, data=data)


def attach(cid, **form):
    return requests.post(f"{API}/conversations/{cid}/attachments", headers=h(), data=form,
                         files={"_dummy": ("", b"")} if False else None)


class TestUploadStart:
    def test_start_ok(self):
        r = start(10 * 1024 * 1024)
        assert r.status_code == 200, r.text
        d = r.json()
        assert isinstance(d["upload_id"], str) and len(d["upload_id"]) == 32
        assert d["chunk_size"] == CHUNK
        up = mdb.uploads.find_one({"_id": d["upload_id"]})
        assert up["chunks"] == 10
        mdb.uploads.delete_one({"_id": d["upload_id"]})

    def test_start_too_big(self):
        assert start(2 * 1024 ** 3 + 1).status_code == 413

    def test_start_invalid(self):
        assert start(0).status_code == 422
        assert requests.post(f"{API}/uploads", headers=h(), json={"filename": "", "size": 10}).status_code == 422

    def test_start_no_auth(self):
        assert requests.post(f"{API}/uploads", json={"filename": "a", "size": 10}).status_code == 401


class TestChunks:
    def test_chunk_errors(self):
        uid = start(CHUNK + 100).json()["upload_id"]
        assert put(uid, 0, b"x" * 100).status_code == 400  # wrong size
        assert put(uid, 1, b"x" * 99).status_code == 400
        assert put(uid, 2, b"x" * 100).status_code == 400  # out of range
        assert put(uid, -1, b"x" * 100).status_code == 400
        assert put(uid, 1, b"x" * 100, role="MEMBER").status_code == 200  # upload_id is the credential for its chunks
        assert put("deadbeef" * 4, 0, b"x").status_code == 404
        assert requests.put(f"{API}/uploads/{uid}/chunks/1", data=b"x" * 100).status_code == 200  # no login token needed
        assert put(uid, 1, b"x" * 100).status_code == 200
        mdb.upload_chunks.delete_many({"upload_id": uid})
        mdb.uploads.delete_one({"_id": uid})


class TestAttachWithUpload:
    def test_full_flow_bytes_identical(self, conv):
        data = os.urandom(12 * 1024 * 1024 + 12345)
        uid = start(len(data)).json()["upload_id"]
        n = -(-len(data) // CHUNK)
        assert n == 13
        for i in range(n - 1):
            assert put(uid, i, data[i * CHUNK:(i + 1) * CHUNK]).status_code == 200
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid})
        assert r.status_code == 400 and "não terminou" in r.json()["detail"]
        # out-of-order re-put of chunk 0 (idempotent)
        assert put(uid, 0, data[:CHUNK]).status_code == 200
        assert put(uid, n - 1, data[(n - 1) * CHUNK:]).status_code == 200
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid, "caption": "TEST_apk"})
        assert r.status_code == 200, r.text
        m = r.json()
        a = m["attachment"]
        assert a["filename"] == "test.apk"
        assert a["content_type"] == "application/vnd.android.package-archive"
        assert a["size"] == len(data)
        assert a["kind"] == "document"
        assert m["delivery"] == "local"
        assert mdb.upload_chunks.count_documents({"upload_id": uid}) == 0
        assert mdb.uploads.count_documents({"_id": uid}) == 0
        fid = a.get("file_id") or a.get("id")
        dl = requests.get(f"{API}/media/{fid}", headers=h())
        assert dl.status_code == 200
        assert dl.content == data
        # reuse
        r2 = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid})
        assert r2.status_code == 404

    def test_other_user_upload_id(self, conv):
        data = os.urandom(1000)
        uid = start(len(data)).json()["upload_id"]
        assert put(uid, 0, data).status_code == 200
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h("MEMBER"), data={"upload_id": uid})
        assert r.status_code == 404
        mdb.upload_chunks.delete_many({"upload_id": uid})
        mdb.uploads.delete_one({"_id": uid})

    def test_no_file_no_upload(self, conv):
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"caption": "x"})
        assert r.status_code == 400

    def test_reply_to_with_upload(self, conv):
        cust = [m for m in requests.get(f"{API}/conversations/{conv}/messages", headers=h()).json() if m["author"] == "customer"][-1]
        data = os.urandom(CHUNK + 10)
        uid = start(len(data), name="r.pdf", ctype="application/pdf").json()["upload_id"]
        assert put(uid, 0, data[:CHUNK]).status_code == 200
        assert put(uid, 1, data[CHUNK:]).status_code == 200
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(), data={"upload_id": uid, "reply_to_id": cust["id"]})
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["attachment"]["filename"] == "r.pdf"
        assert (m.get("reply_to") or {}).get("id") == cust["id"], m.get("reply_to")

    def test_small_direct_upload(self, conv):
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(),
                          files={"file": ("small.apk", io.BytesIO(b"PK" + os.urandom(2000)), "application/vnd.android.package-archive")})
        assert r.status_code == 200, r.text
        assert r.json()["attachment"]["kind"] == "document"
        assert r.json()["attachment"]["filename"] == "small.apk"

    def test_voice_still_works(self, conv):
        f = Path("/app/memory/tone.webm")
        if not f.exists():
            pytest.skip("no audio fixture")
        r = requests.post(f"{API}/conversations/{conv}/attachments", headers=h(),
                          files={"file": (f.name, f.read_bytes(), "audio/webm")}, data={"voice": "true", "seconds": "2"})
        assert r.status_code == 200, r.text
        assert r.json()["attachment"]["kind"] == "audio"
        assert r.json()["attachment"]["content_type"] == "audio/ogg"
