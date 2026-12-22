# Iteration 48: Launcher v2 items 4/5/6 - plan periods, device filters/sort, notes, client portal login, external API key,
# WhatsApp queue, admin terms/keymap, background packs on the TV config.
# Needs ADMIN_TOKEN env (seed_test_session.py). Run with -n 0 (order dependent). Deletes only records it creates.
import io
import os
import secrets
import struct
import zlib

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
S = {"devices": [], "items": [], "layouts": [], "plans": []}


def code():
    return "T" + "".join(secrets.choice(ABC) for _ in range(8))


def png(color=(255, 0, 0)):
    raw = b"".join(b"\x00" + bytes(color) * 4 for _ in range(4))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)  # noqa: E731
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 4, 4, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


@pytest.fixture(scope="module")
def reseller():
    r = requests.post(f"{BASE_URL}/api/launcher-r/login", json={"company": "company_1", "username": "revteste1", "password": "12345"})
    if r.status_code != 200:
        pytest.skip(f"reseller login failed {r.status_code}")
    return {"X-LB-Token": r.json()["token"]}


@pytest.fixture(scope="module", autouse=True)
def restore():
    S["admin0"] = requests.get(f"{API}/admin", headers=ADMIN).json()
    S["bal0"] = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    yield
    for did in S["devices"]:
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    for lid in S["layouts"]:
        requests.delete(f"{API}/layouts/{lid}", headers=ADMIN)
    for iid in S["items"]:
        requests.delete(f"{API}/items/{iid}", headers=ADMIN)
    for pid in S["plans"]:
        requests.delete(f"{API}/plans/{pid}", headers=ADMIN)
    a0 = S["admin0"]
    requests.put(f"{API}/admin", headers=ADMIN, json={"terms": a0.get("terms", ""), "keymap": a0.get("keymap", [])})
    bal = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    diff = S["bal0"]["annual"] - bal["annual"]
    if diff:
        requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": diff})


# --- Plans: new periods + devices
@pytest.mark.parametrize("period", ["two_years", "three_years", "test"])
def test_plan_periods(period):
    r = requests.post(f"{API}/plans", headers=ADMIN, json={"name": f"TEST_{period}", "price_cents": 100, "days": 730, "period": period, "devices": 3})
    assert r.status_code == 200, r.text
    p = r.json()
    S["plans"].append(p["id"])
    assert p["period"] == period and p["devices"] == 3
    got = [x for x in requests.get(f"{API}/plans", headers=ADMIN).json() if x["id"] == p["id"]]
    assert got and got[0]["period"] == period


def test_plan_bad_period():
    r = requests.post(f"{API}/plans", headers=ADMIN, json={"name": "TEST_bad", "price_cents": 100, "days": 30, "period": "weekly"})
    assert r.status_code == 422


# --- Device with client password: hash never returned
def test_create_device_with_client_password():
    c = code()
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": c, "name": "TEST_cli", "client_password": "abcd12", "plan_id": S["plans"][0]})
    assert r.status_code == 200, r.text
    d = r.json()
    S["devices"].append(d["id"])
    S["code"], S["did"] = c, d["id"]
    assert "client_pw_hash" not in d and "client_password" not in d
    items = requests.get(f"{API}/devices", headers=ADMIN, params={"q": c}).json()["items"]
    assert items and all("client_pw_hash" not in x for x in items)
    assert "client_pw_hash" not in requests.get(f"{API}/company_1/device/{c}").text


def test_short_client_password_rejected():
    r = requests.put(f"{API}/devices/{S['did']}", headers=ADMIN, json={"code": S["code"], "name": "TEST_cli", "client_password": "12"})
    assert r.status_code == 400


def test_edit_empty_password_keeps_hash():
    r = requests.put(f"{API}/devices/{S['did']}", headers=ADMIN, json={"code": S["code"], "name": "TEST_cli2", "client_password": "", "plan_id": S["plans"][0]})
    assert r.status_code == 200
    r = requests.post(f"{API}/company_1/client/login", json={"code": S["code"], "password": "abcd12"})
    assert r.status_code == 200


# --- Device list filter/sort
@pytest.mark.parametrize("state", ["active", "soon", "expired", "blocked", "trial"])
def test_devices_state_filter(state):
    r = requests.get(f"{API}/devices", headers=ADMIN, params={"state": state})
    assert r.status_code == 200
    items = r.json()["items"]
    for d in items:
        if state == "blocked":
            assert d["blocked"] is True
        if state == "trial":
            assert d.get("trial") is True
        if state == "expired":
            assert d["state"] == "expired", d
        if state == "active":
            assert not d.get("blocked")
    print(state, r.json()["total"])


def test_devices_sort():
    by_name = [d["name"] for d in requests.get(f"{API}/devices", headers=ADMIN, params={"sort": "name"}).json()["items"]]
    assert by_name == sorted(by_name)
    exp = [d["expires_at"] or "" for d in requests.get(f"{API}/devices", headers=ADMIN, params={"sort": "expires"}).json()["items"]]
    assert exp == sorted(exp)
    old = [d["created_at"] for d in requests.get(f"{API}/devices", headers=ADMIN, params={"sort": "old"}).json()["items"]]
    rec = [d["created_at"] for d in requests.get(f"{API}/devices", headers=ADMIN, params={"sort": "recent"}).json()["items"]]
    assert old == sorted(old) and rec == sorted(rec, reverse=True)


# --- Notes: add / search / paginate / soft delete
def test_notes_flow():
    base = f"{API}/devices/{S['did']}/notes"
    assert requests.post(base, headers=ADMIN, json={"subject": "", "text": "x"}).status_code == 400
    ids = []
    for i in range(12):
        r = requests.post(base, headers=ADMIN, json={"subject": f"TEST_sub{i}", "text": "zebra" if i == 5 else f"text {i}"})
        assert r.status_code == 200
        ids.append(r.json()["id"])
    p1 = requests.get(base, headers=ADMIN).json()
    assert p1["total"] == 12 and len(p1["items"]) == 10
    assert len(requests.get(base, headers=ADMIN, params={"page": 2}).json()["items"]) == 2
    s = requests.get(base, headers=ADMIN, params={"q": "zebra"}).json()
    assert s["total"] == 1 and s["items"][0]["subject"] == "TEST_sub5"
    assert requests.delete(f"{base}/{ids[5]}", headers=ADMIN).status_code == 200
    after = requests.get(base, headers=ADMIN, params={"q": "zebra"}).json()
    assert after["total"] == 0
    assert requests.get(base, headers=ADMIN).json()["total"] == 11


def test_notes_reseller_forbidden(reseller):
    r = requests.get(f"{BASE_URL}/api/launcher-r/devices/{S['did']}/notes", headers=reseller)
    assert r.status_code in (403, 404)


# --- Client portal
def test_client_login_azul():
    r = requests.post(f"{API}/company_1/client/login", json={"code": "AZUL2468K", "password": "1234"})
    assert r.status_code == 200, r.text
    me = requests.get(f"{API}/company_1/client/me", headers={"X-LB-Client": r.json()["token"]})
    assert me.status_code == 200
    j = me.json()
    assert j["code"] == "AZUL2468K" and "status" in j and "expires_at" in j and isinstance(j["payments"], list)
    print("AZUL me:", j)


def test_client_me_bad_token():
    assert requests.get(f"{API}/company_1/client/me", headers={"X-LB-Client": "bad"}).status_code == 401
    assert requests.get(f"{API}/company_1/client/me").status_code == 401


def test_client_login_rate_limit():
    codes = []
    for _ in range(9):
        codes.append(requests.post(f"{API}/company_1/client/login", json={"code": S["code"], "password": "wrong"}).status_code)
    print(codes)
    assert codes[0] == 401 and codes[-1] == 429


# --- External API key
def test_api_key_flow(reseller):
    assert requests.get(f"{BASE_URL}/api/launcher-r/api-key", headers=reseller).status_code == 403
    assert requests.post(f"{BASE_URL}/api/launcher-r/api-key", headers=reseller).status_code == 403
    k1 = requests.post(f"{API}/api-key", headers=ADMIN).json()["key"]
    info = requests.get(f"{API}/api-key", headers=ADMIN).json()
    assert info["active"] and info["hint"].startswith(k1[:8]) and k1 not in str(info)
    r = requests.get(f"{API}/company_1/ext/devices/AZUL2468K", headers={"X-API-Key": k1})
    assert r.status_code == 200 and r.json()["code"] == "AZUL2468K"
    assert requests.get(f"{API}/company_1/ext/devices/NOPE0000", headers={"X-API-Key": k1}).status_code == 404
    assert requests.get(f"{API}/company_1/ext/devices/AZUL2468K").status_code == 401
    # renew my TEST device by its plan
    before = requests.get(f"{API}/company_1/ext/devices/{S['code']}", headers={"X-API-Key": k1}).json()["expires_at"]
    rn = requests.post(f"{API}/company_1/ext/devices/{S['code']}/renew", headers={"X-API-Key": k1}, json={})
    assert rn.status_code == 200, rn.text
    assert rn.json()["expires_at"] > before
    # new key revokes old
    k2 = requests.post(f"{API}/api-key", headers=ADMIN).json()["key"]
    assert requests.get(f"{API}/company_1/ext/devices/AZUL2468K", headers={"X-API-Key": k1}).status_code == 401
    assert requests.get(f"{API}/company_1/ext/devices/AZUL2468K", headers={"X-API-Key": k2}).status_code == 200
    assert requests.delete(f"{API}/api-key", headers=ADMIN).status_code == 200
    assert requests.get(f"{API}/company_1/ext/devices/AZUL2468K", headers={"X-API-Key": k2}).status_code == 401
    assert requests.get(f"{API}/api-key", headers=ADMIN).json()["active"] is False


# --- WhatsApp queue
def test_wa_queue(reseller):
    r = requests.get(f"{API}/whatsapp/queue", headers=ADMIN)
    assert r.status_code == 200 and isinstance(r.json(), list)
    assert all("_id" not in x for x in r.json())
    assert requests.get(f"{BASE_URL}/api/launcher-r/whatsapp/queue", headers=reseller).status_code == 403


# --- Admin terms + keymap
def test_admin_terms_keymap():
    km = [{"key": "F1", "package": "com.google.android.youtube.tv", "action": "app"}]
    r = requests.put(f"{API}/admin", headers=ADMIN, json={"terms": "TEST_terms texto", "keymap": km})
    assert r.status_code == 200, r.text
    t = requests.get(f"{API}/company_1/terms").json()
    assert t["terms"] == "TEST_terms texto" and "brand" in t
    cfg = requests.get(f"{API}/company_1/device/{S['code']}").json()
    assert cfg["keymap"] == km


# --- Background pack
def test_bgpack_on_device():
    bgs = []
    for i, col in enumerate([(255, 0, 0), (0, 255, 0)]):
        f = requests.post(f"{API}/files", headers=ADMIN, files={"file": (f"bg{i}.png", io.BytesIO(png(col)), "image/png")})
        assert f.status_code == 200, f.text
        it = requests.post(f"{API}/items", headers=ADMIN, json={"kind": "background", "name": f"TEST_bg{i}", "file_id": f.json()["file_id"]}).json()
        S["items"].append(it["id"])
        bgs.append(it["id"])
    pack = requests.post(f"{API}/items", headers=ADMIN, json={"kind": "bgpack", "name": "TEST_pack", "item_ids": bgs})
    assert pack.status_code == 200
    S["items"].append(pack.json()["id"])
    lay = requests.post(f"{API}/layouts", headers=ADMIN, json={"name": "TEST_layout_pack", "background_id": pack.json()["id"]}).json()
    S["layouts"].append(lay["id"])
    d = [x for x in requests.get(f"{API}/devices", headers=ADMIN, params={"q": S["code"]}).json()["items"]][0]
    r = requests.put(f"{API}/devices/{S['did']}", headers=ADMIN, json={"code": S["code"], "name": d["name"], "layout_id": lay["id"], "plan_id": S["plans"][0]})
    assert r.status_code == 200
    cfg = requests.get(f"{API}/company_1/device/{S['code']}").json()
    assert len(cfg["layout"]["backgrounds"]) == 2
    assert requests.get(cfg["layout"]["backgrounds"][0]).status_code == 200
    # deleting one background: pack should drop the stale id
    requests.delete(f"{API}/items/{bgs[1]}", headers=ADMIN)
    S["items"].remove(bgs[1])
    cfg = requests.get(f"{API}/company_1/device/{S['code']}").json()
    assert len(cfg["layout"]["backgrounds"]) == 1
    p = [x for x in requests.get(f"{API}/items", headers=ADMIN).json() if x["id"] == pack.json()["id"]][0]
    print("pack item_ids after bg delete:", p["item_ids"])
