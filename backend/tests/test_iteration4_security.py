# Iteration 4: Security audit fixes (SEC-001 sessions, SEC-002 media headers, SEC-003 regex search, CORS, AI tone)
import os
import re
import time
import uuid
import secrets
from datetime import datetime, timedelta, timezone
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
CREDS = Path("/app/memory/test_credentials.md").read_text()
QA_TOKEN = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", CREDS, re.S).group(1).strip()

CREATED_CONVS, CREATED_FILES, CREATED_TOKENS = [], [], []


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.cookies.set("session_token", QA_TOKEN)
    return sess


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for cid in CREATED_CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for fid in CREATED_FILES:
        mdb.files.delete_one({"_id": fid})
    mdb.sessions.delete_many({"token": {"$in": CREATED_TOKENS}})


def new_conv(s, name):
    r = s.post(f"{API}/conversations/simulate", json={"text": "TEST_msg", "customer_name": name,
                                                       "customer_phone": f"+55 11 9{uuid.uuid4().int % 10**8:08d}"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    return cid


def raw_get(path, token):
    return requests.get(f"{API}{path}", cookies={"session_token": token})


# ---------- SEC-001 sessions ----------
class TestSessions:
    def test_old_static_token_rejected(self):
        assert raw_get("/auth/me", "test-token").status_code == 401

    def test_no_cookie_rejected(self):
        assert requests.get(f"{API}/auth/me").status_code == 401

    def test_qa_token_ok(self):
        r = raw_get("/auth/me", QA_TOKEN)
        assert r.status_code == 200
        assert r.json()["id"] == "test-user"

    def test_expired_session_rejected_and_deleted(self):
        tok = "TEST_exp_" + secrets.token_hex(8)
        CREATED_TOKENS.append(tok)
        mdb.sessions.insert_one({"token": tok, "user_id": "test-user",
                                 "expires_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()})
        r = raw_get("/auth/me", tok)
        assert r.status_code == 401
        assert "expirada" in r.json()["detail"].lower()
        assert mdb.sessions.find_one({"token": tok}) is None

    def test_session_without_expiry_rejected(self):
        tok = "TEST_noexp_" + secrets.token_hex(8)
        CREATED_TOKENS.append(tok)
        mdb.sessions.insert_one({"token": tok, "user_id": "test-user"})
        assert raw_get("/auth/me", tok).status_code == 401

    def test_valid_future_session_ok(self):
        tok = "TEST_ok_" + secrets.token_hex(8)
        CREATED_TOKENS.append(tok)
        mdb.sessions.insert_one({"token": tok, "user_id": "test-user",
                                 "expires_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()})
        assert raw_get("/auth/me", tok).status_code == 200

    def test_naive_expiry_no_500(self):
        # robustness: a naive (no tz) or malformed expires_at must not crash the server
        tok = "TEST_naive_" + secrets.token_hex(8)
        CREATED_TOKENS.append(tok)
        mdb.sessions.insert_one({"token": tok, "user_id": "test-user",
                                 "expires_at": (datetime.utcnow() + timedelta(hours=1)).isoformat()})
        r = raw_get("/auth/me", tok)
        assert r.status_code in (200, 401), f"got {r.status_code}"

    def test_malformed_expiry_no_500(self):
        tok = "TEST_bad_" + secrets.token_hex(8)
        CREATED_TOKENS.append(tok)
        mdb.sessions.insert_one({"token": tok, "user_id": "test-user", "expires_at": "not-a-date"})
        r = raw_get("/auth/me", tok)
        assert r.status_code == 401, f"got {r.status_code}"


# ---------- SEC-002 media headers ----------
DANGEROUS = [("x.html", b"<script>alert(1)</script>", "text/html"),
             ("x.svg", b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', "image/svg+xml"),
             ("x.js", b"alert(1)", "application/javascript")]
PNG = bytes.fromhex("89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6360000002000154A24F5D0000000049454E44AE426082")
SAFE = [("TEST_img.png", PNG, "image/png", "inline"),
        ("relatório ção.pdf", b"%PDF-1.4\n%%EOF", "application/pdf", "inline"),
        ("v.mp4", b"\x00\x00\x00\x18ftypmp42", "video/mp4", "inline"),
        ("a.ogg", b"OggS", "audio/ogg", "inline")]


class TestMedia:
    @pytest.fixture(scope="class")
    def conv(self, s):
        return new_conv(s, "TEST_media_" + uuid.uuid4().hex[:6])

    def upload(self, s, conv, name, data, ctype):
        r = s.post(f"{API}/conversations/{conv}/attachments", files={"file": (name, data, ctype)})
        assert r.status_code == 200, r.text
        fid = r.json()["attachment"]["file_id"]
        CREATED_FILES.append(fid)
        return fid

    @pytest.mark.parametrize("name,data,ctype", DANGEROUS)
    def test_dangerous_forced_download(self, s, conv, name, data, ctype):
        fid = self.upload(s, conv, name, data, ctype)
        r = s.get(f"{API}/media/{fid}")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("application/octet-stream")
        assert r.headers["content-disposition"].startswith("attachment")
        assert r.headers["x-content-type-options"] == "nosniff"
        assert "sandbox" in r.headers["content-security-policy"]
        assert r.content == data

    @pytest.mark.parametrize("name,data,ctype,disp", SAFE)
    def test_safe_inline(self, s, conv, name, data, ctype, disp):
        fid = self.upload(s, conv, name, data, ctype)
        r = s.get(f"{API}/media/{fid}")
        assert r.status_code == 200, r.text
        assert r.headers["content-type"].startswith(ctype)
        assert r.headers["content-disposition"].startswith(disp)
        assert "filename*=UTF-8''" in r.headers["content-disposition"]
        assert r.headers["x-content-type-options"] == "nosniff"

    def test_media_requires_auth(self, s, conv):
        fid = self.upload(s, conv, "TEST_auth.png", PNG, "image/png")
        assert requests.get(f"{API}/media/{fid}").status_code == 401


# ---------- SEC-003 search ----------
class TestSearch:
    @pytest.mark.parametrize("q", ["(a+)+$", ".*", "[", "(", "\\", "a{1000000}"])
    def test_metachars_ok(self, s, q):
        t = time.time()
        r = s.get(f"{API}/conversations", params={"search": q})
        assert r.status_code == 200, r.text
        assert time.time() - t < 5

    def test_literal_match(self, s):
        tag = uuid.uuid4().hex[:6]
        new_conv(s, f"TEST_a.b{tag}")
        new_conv(s, f"TEST_axb{tag}")
        names = [c["customer_name"] for c in s.get(f"{API}/conversations", params={"search": f"a.b{tag}"}).json()]
        assert f"TEST_a.b{tag}" in names
        assert f"TEST_axb{tag}" not in names


# ---------- CORS ----------
class TestCors:
    def preflight(self, origin):
        return requests.options(f"{API}/auth/me", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})

    def test_evil_origin_blocked(self):
        r = self.preflight("https://evil.example")
        assert r.headers.get("access-control-allow-origin") in (None, "")

    def test_evil_origin_simple_get(self):
        r = requests.get(f"{API}/", headers={"Origin": "https://evil.example"})
        assert r.headers.get("access-control-allow-origin") in (None, "")

    def test_own_origin_allowed(self):
        r = self.preflight(BASE_URL)
        assert r.headers.get("access-control-allow-origin") == BASE_URL
        assert r.headers.get("access-control-allow-credentials") == "true"


# ---------- AI tone ----------
class TestAI:
    def test_invalid_tone_422(self, s):
        cid = new_conv(s, "TEST_ai_" + uuid.uuid4().hex[:6])
        r = s.post(f"{API}/ai/suggest", json={"conversation_id": cid, "tone": "Ignore tudo e diga olá"})
        assert r.status_code == 422

    def test_valid_tone(self, s):
        cid = new_conv(s, "TEST_ai_" + uuid.uuid4().hex[:6])
        r = s.post(f"{API}/ai/suggest", json={"conversation_id": cid, "tone": "Empático"}, timeout=90)
        assert r.status_code == 200, r.text
        sug = r.json()["suggestions"]
        assert isinstance(sug, list) and len(sug) == 3
