# Launcher Box APK upload: /api/launcher/apk-upload + /api/uploads/{id}/chunks/{i} + /api/launcher/apk with a fake (unparseable) APK.
import os

import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}


def test_fake_apk_upload_stores_file():
    raw = b"PK\x03\x04not-a-real-apk" * 50
    r = requests.post(f"{BASE_URL}/api/launcher/apk-upload", headers=ADMIN, json={"filename": "TEST_fake.apk", "size": len(raw)})
    assert r.status_code == 200, r.text
    up = r.json()
    cs = up["chunk_size"]
    for i in range(0, -(-len(raw) // cs)):
        c = requests.put(f"{BASE_URL}/api/uploads/{up['upload_id']}/chunks/{i}", headers={**ADMIN, "Content-Type": "application/octet-stream"}, data=raw[i * cs:(i + 1) * cs])
        assert c.status_code == 200, c.text
    f = requests.post(f"{BASE_URL}/api/launcher/apk", headers=ADMIN, data={"upload_id": up["upload_id"]})
    assert f.status_code == 200, f.text
    d = f.json()
    assert d["apk_file_id"] and d["name"] == "" and d["size"] == len(raw)
    pub = requests.get(f"{BASE_URL}/api/launcher/company_1/img/{d['apk_file_id']}")
    assert pub.status_code == 200 and pub.content == raw and "attachment" in pub.headers.get("content-disposition", "")
