# Iteration 6: WhatsApp session backup (Object Storage) - API exposure + regression
import os
import re
import time

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip()
BASE_URL = BASE_URL.rstrip("/")


def _token():
    txt = open("/app/memory/test_credentials.md").read()
    m = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", txt)
    return m.group(1).strip() if m else None


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.cookies.set("session_token", _token())
    r = sess.get(f"{BASE_URL}/api/auth/me")
    if r.status_code != 200:
        pytest.skip("QA token invalid")
    return sess


# WhatsApp connection status - internal fields hidden
def test_connection_hides_internal_fields(s):
    r = s.get(f"{BASE_URL}/api/whatsapp/connection")
    assert r.status_code == 200
    d = r.json()
    assert "backup_path" not in d
    assert "install_id" not in d
    assert "_id" not in d and "qr_code" not in d
    assert d.get("status") in ("disconnected", "connecting", "waiting_qr", "connected")
    assert d.get("paired") in (False, None)


def test_connection_requires_auth():
    r = requests.get(f"{BASE_URL}/api/whatsapp/connection")
    assert r.status_code == 401


# Hot reload with watchdog running does not hang
def test_hot_reload_no_hang():
    os.utime("/app/backend/server.py", None)
    time.sleep(3)
    deadline = time.time() + 20
    ok = False
    while time.time() < deadline:
        try:
            r = requests.get(f"{BASE_URL}/api/", timeout=5)
            if r.status_code == 200 and r.json().get("service") == "ZapFlow API":
                ok = True
                break
        except Exception:
            pass
        time.sleep(1)
    assert ok, "backend did not respond within ~23s after reload"


# Regression: inbox list, send message, contacts
def test_inbox_send_and_contacts(s):
    r = s.get(f"{BASE_URL}/api/conversations")
    assert r.status_code == 200
    convs = r.json()
    convs = convs if isinstance(convs, list) else convs.get("items", convs.get("conversations", []))
    assert len(convs) > 0
    cid = convs[0].get("id") or convs[0].get("_id")
    r = s.post(f"{BASE_URL}/api/conversations/{cid}/messages", json={"text": "TEST_iter6 regression"})
    assert r.status_code in (200, 201), r.text
    r = s.get(f"{BASE_URL}/api/conversations/{cid}/messages")
    assert r.status_code == 200
    assert "TEST_iter6 regression" in r.text
    r = s.get(f"{BASE_URL}/api/contacts")
    assert r.status_code == 200
