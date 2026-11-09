# Iteration 27: Training lessons (Treinamentos) CRUD, sanitization, URL validation, PDF upload (direct + chunked), auth
import os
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
LESSONS, UIDS = [], []
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for lid in LESSONS:
        mdb.lessons.delete_one({"_id": lid})
    for uid in UIDS:
        mdb.upload_chunks.delete_many({"upload_id": uid})
        mdb.uploads.delete_one({"_id": uid})


def create(role="ADMIN", **kw):
    body = {"title": "TEST_Aula", **kw}
    r = requests.post(f"{API}/lessons", headers=h(role), json=body)
    if r.status_code == 200:
        LESSONS.append(r.json()["id"])
    return r


# Auth
def test_no_token_401():
    assert requests.get(f"{API}/lessons").status_code == 401
    assert requests.post(f"{API}/lessons", json={"title": "x"}).status_code == 401


# CRUD by member (non-admin)
def test_member_crud():
    r = create("MEMBER", video_url="youtu.be/abc123", content="<p>oi</p>", pdf_url="https://example.com/a.pdf")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["video_url"] == "https://youtu.be/abc123"
    assert d["pdf_url"] == "https://example.com/a.pdf" and d["pdf_file"] is None
    assert d["created_by_name"]
    g = requests.get(f"{API}/lessons/{d['id']}", headers=h("MEMBER"))
    assert g.status_code == 200 and g.json()["title"] == "TEST_Aula"
    assert any(x["id"] == d["id"] for x in requests.get(f"{API}/lessons", headers=h()).json())
    u = requests.put(f"{API}/lessons/{d['id']}", headers=h("MEMBER"), json={"title": "TEST_Aula edit", "content": "<p>x</p>"})
    assert u.status_code == 200 and u.json()["title"] == "TEST_Aula edit" and u.json()["video_url"] is None
    assert requests.get(f"{API}/lessons/{d['id']}", headers=h()).json()["title"] == "TEST_Aula edit"
    dl = requests.delete(f"{API}/lessons/{d['id']}", headers=h("MEMBER"))
    assert dl.status_code == 200
    assert requests.get(f"{API}/lessons/{d['id']}", headers=h()).status_code == 404


def test_404s():
    assert requests.get(f"{API}/lessons/nope", headers=h()).status_code == 404
    assert requests.put(f"{API}/lessons/nope", headers=h(), json={"title": "x"}).status_code == 404
    assert requests.delete(f"{API}/lessons/nope", headers=h()).status_code == 404


# Sanitization
def test_sanitize():
    html = ('<h2>T</h2><p><strong>b</strong><em>i</em></p><ul><li>a</li></ul><blockquote>q</blockquote>'
            '<a href="https://x.com">l</a><a href="javascript:alert(1)">j</a><script>alert(1)</script>'
            '<img src=x onerror=alert(1)><p onclick="x()">c</p><iframe src="https://e.com"></iframe>')
    c = create(content=html).json()["content"]
    for keep in ("<h2>", "<strong>", "<em>", "<ul>", "<li>", "<blockquote>", 'href="https://x.com"'):
        assert keep in c, (keep, c)
    for bad in ("<script", "<img", "onerror", "onclick", "javascript:", "<iframe"):
        assert bad not in c, (bad, c)


# Validation
@pytest.mark.parametrize("field,val", [("video_url", "ftp://x.com/a"), ("pdf_url", "https://"), ("video_url", "http:///x")])
def test_invalid_url_422(field, val):
    assert create(**{field: val}).status_code == 422


def test_title_required():
    assert create(title="").status_code == 422
    assert create(title="x" * 151).status_code == 422


def test_pdf_file_validation():
    assert create(pdf_file={"file_id": "abc", "content_type": "image/png"}).status_code == 400  # server checks its own file records
    assert create(pdf_file={"content_type": "application/pdf"}).status_code == 422


# PDF upload
def test_pdf_direct_and_media():
    r = requests.post(f"{API}/lessons/pdf", headers=h("MEMBER"), files={"file": ("TEST_m.pdf", PDF, "application/pdf")})
    assert r.status_code == 200, r.text
    att = r.json()
    assert att["file_id"] and att["content_type"] == "application/pdf"
    l = create("MEMBER", pdf_file=att).json()
    assert l["pdf_file"]["file_id"] == att["file_id"]
    m = requests.get(f"{API}/media/{att['file_id']}", headers=h())
    assert m.status_code == 200 and m.content.startswith(b"%PDF-")
    assert m.headers["content-type"].startswith("application/pdf")
    assert m.headers["content-disposition"].startswith("inline")


def test_pdf_rejects_non_pdf():
    r = requests.post(f"{API}/lessons/pdf", headers=h(), files={"file": ("TEST_fake.pdf", b"hello world", "application/pdf")})
    assert r.status_code == 400 and r.json()["detail"] == "O arquivo não é um PDF"
    assert requests.post(f"{API}/lessons/pdf", headers=h()).status_code == 400


def test_pdf_chunked():
    data = PDF + b"0" * (1024 * 1024 + 500)
    s = requests.post(f"{API}/uploads", headers=h(), json={"filename": "TEST_big.pdf", "content_type": "application/pdf", "size": len(data)})
    assert s.status_code == 200, s.text
    uid, cs = s.json()["upload_id"], s.json()["chunk_size"]
    UIDS.append(uid)
    for i in range(0, (len(data) + cs - 1) // cs):
        p = requests.put(f"{API}/uploads/{uid}/chunks/{i}", data=data[i * cs:(i + 1) * cs], headers={"Content-Type": "application/octet-stream"})
        assert p.status_code == 200, p.text
    r = requests.post(f"{API}/lessons/pdf", headers=h(), data={"upload_id": uid})
    assert r.status_code == 200, r.text
    assert r.json()["size"] == len(data) and r.json()["filename"] == "TEST_big.pdf"
    assert mdb.uploads.find_one({"_id": uid}) is None


def test_pdf_chunked_non_pdf_released():
    data = b"X" * (1024 * 1024 + 10)
    s = requests.post(f"{API}/uploads", headers=h(), json={"filename": "TEST_bad.pdf", "content_type": "application/pdf", "size": len(data)})
    uid, cs = s.json()["upload_id"], s.json()["chunk_size"]
    UIDS.append(uid)
    for i in range(0, (len(data) + cs - 1) // cs):
        requests.put(f"{API}/uploads/{uid}/chunks/{i}", data=data[i * cs:(i + 1) * cs], headers={"Content-Type": "application/octet-stream"})
    r = requests.post(f"{API}/lessons/pdf", headers=h(), data={"upload_id": uid})
    assert r.status_code == 400 and r.json()["detail"] == "O arquivo não é um PDF"
