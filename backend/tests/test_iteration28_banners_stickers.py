# Iteration 28: Banners (CRUD, download, send to chat), Stickers (images/ZIP -> 512 webp, send, delete), lesson PDF soft-delete
import io
import os
import random
import zipfile
from pathlib import Path

import pytest
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
CONVS, PKS, BANNERS, STICKERS, LESSONS = [], [], [], [], []
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


def img(fmt="PNG", size=(300, 150), color=(255, 0, 0, 255)):
    b = io.BytesIO()
    mode = "RGBA" if fmt in ("PNG", "WEBP") else "RGB"
    Image.new(mode, size, color[:len(mode)]).save(b, fmt)
    return b.getvalue()


def gif_anim():
    b = io.BytesIO()
    frames = [Image.new("RGB", (100, 100), c) for c in ((255, 0, 0), (0, 255, 0), (0, 0, 255))]
    frames[0].save(b, "GIF", save_all=True, append_images=frames[1:], duration=100, loop=0)
    return b.getvalue()


def sim(name="TEST_StickerCli"):
    phone = f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
    r = requests.post(f"{API}/conversations/simulate", headers=h(), json={"text": "oi", "customer_name": name, "customer_phone": phone})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CONVS.append(cid)
    PKS.append(mdb.conversations.find_one({"_id": cid})["phone_key"])
    return cid


def msgs(cid):
    return requests.get(f"{API}/conversations/{cid}/messages", headers=h()).json()


def add_stickers(files, role="ADMIN"):
    r = requests.post(f"{API}/stickers", headers=h(role), files=[("files", f) for f in files])
    if r.status_code == 200:
        STICKERS.extend(s["id"] for s in r.json()["added"])
    return r


def add_banner(data, name="TEST_banner.png", ctype="image/png", title="TEST_Banner", role="ADMIN"):
    r = requests.post(f"{API}/banners", headers=h(role), files={"file": (name, data, ctype)}, data={"title": title})
    if r.status_code == 200:
        BANNERS.append(r.json()["id"])
    return r


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for cid in CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for pk in PKS:
        if pk:
            mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}})
    for b in BANNERS:
        mdb.banners.delete_one({"_id": b})
    for s in STICKERS:
        mdb.stickers.delete_one({"_id": s})
    for lid in LESSONS:
        mdb.lessons.delete_one({"_id": lid})


# Auth
def test_auth_required():
    assert requests.get(f"{API}/banners").status_code == 401
    assert requests.get(f"{API}/stickers").status_code == 401
    assert requests.post(f"{API}/stickers", files={"files": ("a.png", img(), "image/png")}).status_code == 401
    assert requests.post(f"{API}/banners", files={"file": ("a.png", img(), "image/png")}).status_code == 401


# Banners
class TestBanners:
    def test_create_list_media_member(self):
        r = add_banner(img("JPEG", (1200, 600)), "TEST_promo.jpg", "image/jpeg", "TEST_Promo junho", role="MEMBER")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["title"] == "TEST_Promo junho" and d["created_by_name"]
        assert d["image"]["content_type"] == "image/jpeg" and d["image"]["kind"] == "image"
        lst = requests.get(f"{API}/banners", headers=h()).json()
        assert any(x["id"] == d["id"] for x in lst)
        m = requests.get(f"{API}/media/{d['image']['file_id']}", headers=h())
        assert m.status_code == 200 and m.headers["content-type"].startswith("image/jpeg")

    def test_title_defaults_to_filename(self):
        r = add_banner(img(), "TEST_semtitulo.png", title="   ")
        assert r.status_code == 200 and r.json()["title"] == "TEST_semtitulo"

    def test_content_sniffed_not_trusted(self):
        # PNG bytes declared as gif -> stored as png
        r = add_banner(img(), "TEST_x.gif", "image/gif")
        assert r.status_code == 200 and r.json()["image"]["content_type"] == "image/png"

    def test_non_image_400(self):
        r = add_banner(b"%PDF-1.4 hello", "TEST_doc.pdf", "application/pdf")
        assert r.status_code == 400 and "imagem" in r.json()["detail"]
        r2 = add_banner(b"not an image", "TEST_fake.png", "image/png")
        assert r2.status_code == 400
        assert requests.post(f"{API}/banners", headers=h(), data={"title": "x"}).status_code == 400

    def test_send_to_conversation(self):
        cid = sim()
        b = add_banner(img(), "TEST_send.png").json()
        r = requests.post(f"{API}/banners/{b['id']}/send", headers=h("MEMBER"), json={"conversation_ids": [cid], "phones": []})
        assert r.status_code == 200, r.text
        sent = r.json()["sent"]
        assert len(sent) == 1 and sent[0]["conversation_id"] == cid and sent[0]["delivery"] in ("local", "failed", "queued", "sent")
        m = [x for x in msgs(cid) if x["id"] == sent[0]["message_id"]][0]
        assert m["attachment"]["file_id"] == b["image"]["file_id"] and m["attachment"]["kind"] == "image"
        assert not m.get("forwarded")
        # delete banner: file referenced by message -> kept
        assert requests.delete(f"{API}/banners/{b['id']}", headers=h()).status_code == 200
        assert mdb.files.find_one({"_id": b["image"]["file_id"]})["is_deleted"] is False
        assert requests.get(f"{API}/media/{b['image']['file_id']}", headers=h()).status_code == 200

    def test_send_validation(self):
        b = add_banner(img()).json()
        assert requests.post(f"{API}/banners/{b['id']}/send", headers=h(), json={"conversation_ids": [], "phones": []}).status_code == 400
        assert requests.post(f"{API}/banners/nope/send", headers=h(), json={"conversation_ids": ["x"]}).status_code == 404
        assert requests.post(f"{API}/banners/{b['id']}/send", headers=h(), json={"conversation_ids": ["does-not-exist"]}).status_code == 404

    def test_delete_unreferenced_soft_deletes_file(self):
        b = add_banner(img()).json()
        r = requests.delete(f"{API}/banners/{b['id']}", headers=h("MEMBER"))
        assert r.status_code == 200
        assert mdb.files.find_one({"_id": b["image"]["file_id"]})["is_deleted"] is True
        assert not any(x["id"] == b["id"] for x in requests.get(f"{API}/banners", headers=h()).json())
        assert requests.delete(f"{API}/banners/{b['id']}", headers=h()).status_code == 404


# Stickers
class TestStickers:
    def test_add_multiple_images_webp_512(self):
        r = add_stickers([("TEST_a.png", img(), "image/png"), ("TEST_b.jpg", img("JPEG"), "image/jpeg"),
                          ("TEST_c.webp", img("WEBP"), "image/webp")], role="MEMBER")
        assert r.status_code == 200, r.text
        d = r.json()
        assert len(d["added"]) == 3 and d["skipped"] == 0
        s = d["added"][0]
        f = mdb.files.find_one({"_id": s["file_id"]})
        assert f["content_type"] == "image/webp"
        m = requests.get(f"{API}/media/{s['file_id']}", headers=h())
        im = Image.open(io.BytesIO(m.content))
        assert im.format == "WEBP" and im.size == (512, 512) and len(m.content) <= 100_000
        lst = requests.get(f"{API}/stickers", headers=h()).json()
        assert {x["id"] for x in d["added"]} <= {x["id"] for x in lst}

    def test_animated_gif(self):
        r = add_stickers([("TEST_anim.gif", gif_anim(), "image/gif")])
        assert r.status_code == 200, r.text
        assert r.json()["added"][0]["animated"] is True

    def test_zip_skips_non_images(self):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("pack/TEST_z1.png", img())
            z.writestr("pack/TEST_z2.jpg", img("JPEG"))
            z.writestr("pack/readme.txt", "hello")
            z.writestr("__MACOSX/pack/._TEST_z1.png", b"junk")
            z.writestr("pack/broken.png", b"not png")
        r = add_stickers([("TEST_pack.zip", b.getvalue(), "application/zip")])
        assert r.status_code == 200, r.text
        d = r.json()
        assert len(d["added"]) == 2 and d["skipped"] == 2
        assert {s["name"] for s in d["added"]} == {"TEST_z1", "TEST_z2"}

    def test_invalid_inputs(self):
        assert add_stickers([("TEST_x.txt", b"hello", "text/plain")]).status_code == 400
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("a.txt", "x")
        assert add_stickers([("TEST_empty.zip", b.getvalue(), "application/zip")]).status_code == 400
        assert add_stickers([("TEST_bad.zip", b"PK\x03\x04garbage", "application/zip")]).status_code == 400
        assert requests.post(f"{API}/stickers", headers=h()).status_code == 400

    def test_send_sticker_and_delete_keeps_file(self):
        cid = sim()
        s = add_stickers([("TEST_send.png", img(), "image/png")]).json()["added"][0]
        r = requests.post(f"{API}/conversations/{cid}/sticker", headers=h("MEMBER"), json={"sticker_id": s["id"]})
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["attachment"]["file_id"] == s["file_id"] and m["attachment"]["sticker"] is True
        assert m["delivery"] in ("local", "failed", "queued", "sent")
        stored = [x for x in msgs(cid) if x["id"] == m["id"]][0]
        assert stored["attachment"]["sticker"] is True and stored["attachment"]["content_type"] == "image/webp"
        assert requests.delete(f"{API}/stickers/{s['id']}", headers=h()).status_code == 200
        assert mdb.files.find_one({"_id": s["file_id"]})["is_deleted"] is False
        assert requests.get(f"{API}/media/{s['file_id']}", headers=h()).status_code == 200
        assert requests.post(f"{API}/conversations/{cid}/sticker", headers=h(), json={"sticker_id": s["id"]}).status_code == 404

    def test_sticker_reply_and_forward(self):
        cid, cid2 = sim(), sim()
        cust = [x for x in msgs(cid) if x["author"] == "customer"][-1]
        s = add_stickers([("TEST_rf.png", img(), "image/png")]).json()["added"][0]
        r = requests.post(f"{API}/conversations/{cid}/sticker", headers=h(), json={"sticker_id": s["id"], "reply_to_id": cust["id"]})
        assert r.status_code == 200, r.text
        assert (r.json().get("reply_to") or {}).get("id") == cust["id"]
        f = requests.post(f"{API}/messages/{r.json()['id']}/forward", headers=h(), json={"conversation_ids": [cid2], "phones": []})
        assert f.status_code == 200, f.text
        fm = [x for x in msgs(cid2) if x["id"] == f.json()["sent"][0]["message_id"]][0]
        assert fm["forwarded"] is True and fm["attachment"]["sticker"] is True

    def test_delete_unreferenced_sticker(self):
        s = add_stickers([("TEST_del.png", img(), "image/png")]).json()["added"][0]
        assert requests.delete(f"{API}/stickers/{s['id']}", headers=h("MEMBER")).status_code == 200
        assert mdb.files.find_one({"_id": s["file_id"]})["is_deleted"] is True
        assert requests.delete(f"{API}/stickers/{s['id']}", headers=h()).status_code == 404
        cid = sim()
        assert requests.post(f"{API}/conversations/{cid}/sticker", headers=h(), json={"sticker_id": "nope"}).status_code == 404


# Lesson PDF soft-delete
class TestLessonPdfDrop:
    def _pdf(self):
        r = requests.post(f"{API}/lessons/pdf", headers=h(), files={"file": ("TEST_l.pdf", PDF, "application/pdf")})
        assert r.status_code == 200, r.text
        return r.json()

    def test_replace_and_delete(self):
        p1, p2 = self._pdf(), self._pdf()
        l = requests.post(f"{API}/lessons", headers=h(), json={"title": "TEST_AulaPdf", "pdf_file": p1}).json()
        LESSONS.append(l["id"])
        u = requests.put(f"{API}/lessons/{l['id']}", headers=h(), json={"title": "TEST_AulaPdf", "pdf_file": p2})
        assert u.status_code == 200 and u.json()["pdf_file"]["file_id"] == p2["file_id"]
        assert mdb.files.find_one({"_id": p1["file_id"]})["is_deleted"] is True
        assert mdb.files.find_one({"_id": p2["file_id"]})["is_deleted"] is False
        # same pdf kept on update without change
        u2 = requests.put(f"{API}/lessons/{l['id']}", headers=h(), json={"title": "TEST_AulaPdf2", "pdf_file": p2})
        assert u2.status_code == 200 and mdb.files.find_one({"_id": p2["file_id"]})["is_deleted"] is False
        assert requests.delete(f"{API}/lessons/{l['id']}", headers=h()).status_code == 200
        assert mdb.files.find_one({"_id": p2["file_id"]})["is_deleted"] is True

    def test_remove_pdf_on_update(self):
        p = self._pdf()
        l = requests.post(f"{API}/lessons", headers=h(), json={"title": "TEST_AulaPdf3", "pdf_file": p}).json()
        LESSONS.append(l["id"])
        u = requests.put(f"{API}/lessons/{l['id']}", headers=h(), json={"title": "TEST_AulaPdf3", "pdf_file": None})
        assert u.status_code == 200 and u.json()["pdf_file"] is None
        assert mdb.files.find_one({"_id": p["file_id"]})["is_deleted"] is True
