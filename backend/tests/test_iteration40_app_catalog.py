# App catalog (logo, Downloader/NTDown codes, APK, link) CRUD + send-to-chat tests
import os, re, io, struct, zlib
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
API = f"{BASE_URL}/api"


def _tokens():
    toks = re.findall(r"TOKEN=(\S+)", open("/tmp/creds.txt").read())
    return toks[0], toks[1]


ADMIN, MEMBER = _tokens()
H = {"Authorization": f"Bearer {ADMIN}"}
CREATED = {"apps": [], "convs": []}


def png_bytes():
    raw = b"\x00\xff\x00\x00"
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


@pytest.fixture(scope="module")
def logo():
    r = requests.post(f"{API}/app-catalog/file", headers=H, files={"file": ("TEST_logo.png", png_bytes(), "image/png")})
    assert r.status_code == 200, r.text
    d = r.json(); assert d["file_id"] and d["content_type"].startswith("image/")
    return d


@pytest.fixture(scope="module")
def apk():
    # >1MB via chunked upload
    data = os.urandom(1024 * 1024 + 300_000)
    r = requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST_app.apk", "content_type": "application/octet-stream", "size": len(data)})
    assert r.status_code == 200, r.text
    up = r.json(); cs = up["chunk_size"]
    for i in range((len(data) + cs - 1) // cs):
        rr = requests.put(f"{API}/uploads/{up['upload_id']}/chunks/{i}", data=data[i * cs:(i + 1) * cs], headers={"Content-Type": "application/octet-stream"})
        assert rr.status_code in (200, 204), rr.text
    r = requests.post(f"{API}/app-catalog/file", headers=H, data={"upload_id": up["upload_id"]})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["content_type"] == "application/vnd.android.package-archive"
    assert d.get("size") == len(data)
    return d


@pytest.fixture(scope="module")
def conv():
    r = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST_ oi", "customer_name": "TEST_AppCatalog", "customer_phone": "+55 11 90000-4040"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]; CREATED["convs"].append(cid)
    return cid


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for aid in CREATED["apps"]:
        requests.delete(f"{API}/app-catalog/{aid}", headers=H)
    with open("/tmp/iter40_convs.txt", "w") as f:
        f.write("\n".join(CREATED["convs"]))


def test_auth_required():
    assert requests.get(f"{API}/app-catalog").status_code in (401, 403)
    assert requests.post(f"{API}/app-catalog", json={"name": "x"}).status_code in (401, 403)


def test_create_get_update(logo, apk):
    body = {"name": "TEST_App One", "downloader": "123456", "ntdown": "7890", "link": " https://example.com/a.apk ", "notes": "TEST notes", "logo": logo, "apk": apk}
    r = requests.post(f"{API}/app-catalog", headers=H, json=body)
    assert r.status_code == 200, r.text
    a = r.json(); CREATED["apps"].append(a["id"])
    assert a["name"] == "TEST_App One" and a["link"] == "https://example.com/a.apk"
    assert a["logo"]["file_id"] == logo["file_id"] and a["apk"]["file_id"] == apk["file_id"]
    lst = requests.get(f"{API}/app-catalog", headers=H).json()
    assert any(x["id"] == a["id"] and x["downloader"] == "123456" for x in lst)
    assert all("_id" not in x for x in lst)
    r = requests.put(f"{API}/app-catalog/{a['id']}", headers=H, json={**body, "name": "TEST_App One B", "ntdown": "1111"})
    assert r.status_code == 200 and r.json()["ntdown"] == "1111"
    lst = requests.get(f"{API}/app-catalog", headers=H).json()
    assert any(x["id"] == a["id"] and x["name"] == "TEST_App One B" for x in lst)


def test_validation(apk):
    assert requests.post(f"{API}/app-catalog", headers=H, json={"name": ""}).status_code == 422
    # apk as logo -> 400
    r = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_bad", "logo": apk})
    assert r.status_code == 400, r.text
    # forged file id is dropped
    r = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_forged", "logo": {"file_id": "nope", "filename": "x.png", "content_type": "image/png"}})
    if r.status_code == 200:
        CREATED["apps"].append(r.json()["id"]); assert r.json()["logo"] is None
    assert requests.put(f"{API}/app-catalog/doesnotexist", headers=H, json={"name": "x"}).status_code == 404
    assert requests.delete(f"{API}/app-catalog/doesnotexist", headers=H).status_code == 404


def test_link_without_http_backend():
    # Frontend blocks it; record whether backend also validates
    r = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_nohttp", "link": "javascript:alert(1)"})
    if r.status_code == 200:
        CREATED["apps"].append(r.json()["id"])
    print("backend link validation status:", r.status_code)


def test_send_with_and_without_apk(logo, apk, conv):
    r = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_Send", "downloader": "555", "ntdown": "666", "link": "https://ex.com/s", "logo": logo, "apk": apk})
    aid = r.json()["id"]; CREATED["apps"].append(aid)
    before = len(requests.get(f"{API}/conversations/{conv}/messages", headers=H).json())
    r = requests.post(f"{API}/conversations/{conv}/send-app/{aid}", headers=H, json={"apk": True})
    assert r.status_code == 200, r.text
    msgs = requests.get(f"{API}/conversations/{conv}/messages", headers=H).json()
    new = msgs[before:]
    assert len(new) == 2, new
    txt = new[0].get("text") or new[0].get("content") or ""
    assert "TEST_Send" in txt and "Código Downloader" in txt and "Código NTDown" in txt and "Baixar pelo navegador" in txt
    before = len(msgs)
    r = requests.post(f"{API}/conversations/{conv}/send-app/{aid}", headers=H, json={"apk": False})
    assert r.status_code == 200
    msgs = requests.get(f"{API}/conversations/{conv}/messages", headers=H).json()
    assert len(msgs) - before == 1


def test_send_without_logo_text_only(conv):
    r = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_NoLogo", "downloader": "9"})
    aid = r.json()["id"]; CREATED["apps"].append(aid)
    before = len(requests.get(f"{API}/conversations/{conv}/messages", headers=H).json())
    r = requests.post(f"{API}/conversations/{conv}/send-app/{aid}", headers=H, json={"apk": True})
    assert r.status_code == 200, r.text
    msgs = requests.get(f"{API}/conversations/{conv}/messages", headers=H).json()
    assert len(msgs) - before == 1


def test_delete_and_send_deleted(conv):
    r = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_Del"})
    aid = r.json()["id"]
    assert requests.delete(f"{API}/app-catalog/{aid}", headers=H).status_code == 200
    assert all(x["id"] != aid for x in requests.get(f"{API}/app-catalog", headers=H).json())
    assert requests.post(f"{API}/conversations/{conv}/send-app/{aid}", headers=H, json={}).status_code == 404


def test_member_access():
    r = requests.get(f"{API}/app-catalog", headers={"Authorization": f"Bearer {MEMBER}"})
    print("member list:", r.status_code)
    assert r.status_code == 200
