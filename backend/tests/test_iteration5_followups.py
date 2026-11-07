# Iteration 5: follow-ups from iteration 4 (session expiry parsing, PDF CSP exemption, media_kind for non-previewable images)
import os
import re
import uuid
import secrets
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


def me(token):
    return requests.get(f"{API}/auth/me", cookies={"session_token": token})


def mk_session(prefix, expires):
    tok = f"TEST_{prefix}_" + secrets.token_hex(8)
    CREATED_TOKENS.append(tok)
    mdb.sessions.insert_one({"token": tok, "user_id": "test-user", "expires_at": expires})
    return tok


# ---------- current_user expiry parsing ----------
class TestSessionExpiry:
    def test_malformed_401_and_deleted(self):
        tok = mk_session("bad", "not-a-date")
        r = me(tok)
        assert r.status_code == 401, r.text
        assert mdb.sessions.find_one({"token": tok}) is None

    def test_naive_future_is_utc_ok(self):
        tok = mk_session("naivefut", "2099-01-01T00:00:00")
        r = me(tok)
        assert r.status_code == 200, r.text
        assert r.json()["id"] == "test-user"
        assert mdb.sessions.find_one({"token": tok}) is not None

    def test_naive_past_401(self):
        tok = mk_session("naivepast", "2000-01-01T00:00:00")
        assert me(tok).status_code == 401
        assert mdb.sessions.find_one({"token": tok}) is None

    def test_non_string_expiry_401(self):
        tok = mk_session("int", 12345)
        assert me(tok).status_code == 401

    def test_empty_string_expiry_401(self):
        tok = mk_session("empty", "")
        assert me(tok).status_code == 401

    def test_old_static_token_rejected(self):
        assert me("test-token").status_code == 401

    def test_qa_token_ok(self):
        assert me(QA_TOKEN).status_code == 200


# ---------- media headers & kinds ----------
PNG = bytes.fromhex("89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6360000002000154A24F5D0000000049454E44AE426082")


@pytest.fixture(scope="module")
def conv(s):
    r = s.post(f"{API}/conversations/simulate", json={"text": "TEST_msg", "customer_name": "TEST_it5_" + uuid.uuid4().hex[:6],
                                                       "customer_phone": f"+55 11 9{uuid.uuid4().int % 10**8:08d}"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    return cid


def upload(s, conv, name, data, ctype):
    r = s.post(f"{API}/conversations/{conv}/attachments", files={"file": (name, data, ctype)})
    assert r.status_code == 200, r.text
    att = r.json()["attachment"]
    CREATED_FILES.append(att["file_id"])
    return att


class TestMedia:
    def test_pdf_inline_no_csp(self, s, conv):
        att = upload(s, conv, "TEST_doc.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")
        assert att["kind"] == "document"
        r = s.get(f"{API}/media/{att['file_id']}")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("application/pdf")
        assert r.headers["content-disposition"].startswith("inline")
        assert r.headers["x-content-type-options"] == "nosniff"
        assert "content-security-policy" not in {k.lower() for k in r.headers}

    @pytest.mark.parametrize("name,data,ctype", [
        ("x.html", b"<script>alert(1)</script>", "text/html"),
        ("x.svg", b'<svg xmlns="http://www.w3.org/2000/svg"/>', "image/svg+xml"),
        ("x.js", b"alert(1)", "application/javascript")])
    def test_dangerous_attachment_with_csp(self, s, conv, name, data, ctype):
        att = upload(s, conv, name, data, ctype)
        r = s.get(f"{API}/media/{att['file_id']}")
        assert r.headers["content-type"].startswith("application/octet-stream")
        assert r.headers["content-disposition"].startswith("attachment")
        assert "sandbox" in r.headers.get("content-security-policy", "")

    @pytest.mark.parametrize("name,ctype,kind", [
        ("p.png", "image/png", "image"), ("j.jpg", "image/jpeg", "image"),
        ("w.webp", "image/webp", "image"), ("g.gif", "image/gif", "image"),
        ("v.mp4", "video/mp4", "video"), ("a.ogg", "audio/ogg", "audio")])
    def test_safe_inline_with_csp(self, s, conv, name, ctype, kind):
        att = upload(s, conv, "TEST_" + name, PNG, ctype)
        assert att["kind"] == kind
        r = s.get(f"{API}/media/{att['file_id']}")
        assert r.headers["content-type"].startswith(ctype)
        assert r.headers["content-disposition"].startswith("inline")
        assert "sandbox" in r.headers.get("content-security-policy", "")

    @pytest.mark.parametrize("name,ctype", [("x.svg", "image/svg+xml"), ("x.bmp", "image/bmp"), ("x.heic", "image/heic")])
    def test_non_previewable_images_are_documents(self, s, conv, name, ctype):
        att = upload(s, conv, "TEST_" + name, b"data", ctype)
        assert att["kind"] == "document"
        msgs = s.get(f"{API}/conversations/{conv}/messages").json()
        found = [m for m in (msgs if isinstance(msgs, list) else msgs.get("messages", []))
                 if (m.get("attachment") or {}).get("file_id") == att["file_id"]]
        if found:
            assert found[0]["attachment"]["kind"] == "document"


# ---------- quick regression ----------
class TestRegression:
    @pytest.mark.parametrize("q", ["(a+)+$", "[", ".*"])
    def test_regex_search(self, s, q):
        assert s.get(f"{API}/conversations", params={"search": q}).status_code == 200

    def test_send_message(self, s, conv):
        r = s.post(f"{API}/conversations/{conv}/messages", json={"text": "TEST_reply it5"})
        assert r.status_code == 200, r.text
