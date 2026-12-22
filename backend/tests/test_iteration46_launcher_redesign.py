# Launcher redesign (iteration 46): profile email/pix_type, reseller new_password, devices?expiring, /me branding, pix_key(kind).
# Needs ADMIN_TOKEN env (seed_test_session.py). Run with -n 0 (order dependent). Restores settings + reseller password at the end.
import os
import secrets
from datetime import date, timedelta
from zoneinfo import ZoneInfo
from datetime import datetime

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
RAPI = f"{BASE_URL}/api/launcher-r"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
TAG = secrets.token_hex(3).upper()
S = {"devices": []}


def today():
    return datetime.now(ZoneInfo("America/Sao_Paulo")).date()


def tlv(payload: str) -> dict:
    out, i = {}, 0
    while i < len(payload):
        k, n = payload[i:i + 2], int(payload[i + 2:i + 4])
        out[k] = payload[i + 4:i + 4 + n]
        i += 4 + n
    return out


def rlogin(pw="12345"):
    return requests.post(f"{RAPI}/login", json={"company": "company_1", "username": "revteste1", "password": pw})


@pytest.fixture(scope="module", autouse=True)
def restore():
    S["settings0"] = requests.get(f"{API}/settings", headers=ADMIN).json()
    S["w0"] = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    yield
    s0 = S["settings0"]
    requests.put(f"{API}/settings", headers=ADMIN, json={"profile": s0["profile"], "billing": {"tv_mode": s0["billing"]["tv_mode"]},
                                                       "branding": s0["branding"]})
    for did in S["devices"]:
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    w1 = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    if w1["annual"] != S["w0"]["annual"]:
        requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": S["w0"]["annual"] - w1["annual"]})
    # reseller password back to 12345
    t = S.get("rtoken")
    if t and rlogin("12345").status_code != 200:
        requests.put(f"{RAPI}/settings", headers={"X-LB-Token": t}, json={"new_password": "12345"})


# --- profile email + pix_type ---
def test_settings_defaults_have_email_pix_type():
    p = S["settings0"]["profile"]
    assert "email" in p and "pix_type" in p


def test_profile_email_pix_type_persist():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {**S["settings0"]["profile"], "email": "TEST_contato@example.com", "pix_type": "cpf"}})
    assert r.status_code == 200, r.text
    g = requests.get(f"{API}/settings", headers=ADMIN).json()
    assert g["profile"]["email"] == "TEST_contato@example.com"
    assert g["profile"]["pix_type"] == "cpf"
    assert g["profile"]["store"] == S["settings0"]["profile"]["store"]  # untouched


def test_invalid_pix_type_ignored():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"pix_type": "bogus"}})
    assert r.status_code == 200
    assert r.json()["profile"]["pix_type"] == "cpf"


def test_partial_profile_keeps_other_fields():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"hours": "TEST_8h-18h"}})
    assert r.status_code == 200
    p = r.json()["profile"]
    assert p["hours"] == "TEST_8h-18h" and p["email"] == "TEST_contato@example.com"


def test_root_new_password_400():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"new_password": "abcdef"})
    assert r.status_code == 400


# --- /me branding ---
def test_me_branding():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"branding": {**S["settings0"]["branding"], "name": f"TEST_Brand_{TAG}"}})
    assert r.status_code == 200
    me = requests.get(f"{API}/me", headers=ADMIN).json()
    assert me["branding"]["name"] == f"TEST_Brand_{TAG}"
    assert "color" in me["branding"]


# --- static pix payload respects pix_type ---
def _pix_key_in_payload():
    d = requests.get(f"{API}/company_1/device/F2TEST01").json()
    ps = d.get("pix_static")
    assert ps, d
    return tlv(tlv(ps["payload"])["26"])["01"]


def test_pix_type_phone_payload():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"pix": "(11) 98765-4321", "pix_type": "phone"}, "billing": {"tv_mode": "pix_key"}})
    assert r.status_code == 200
    assert _pix_key_in_payload() == "+5511987654321"


def test_pix_type_cpf_payload():
    requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"pix": "123.456.789-09", "pix_type": "cpf"}})
    assert _pix_key_in_payload() == "12345678909"


def test_pix_type_random_payload():
    k = "123e4567-e89b-12d3-a456-426614174000"
    requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"pix": k, "pix_type": "random"}})
    assert _pix_key_in_payload() == k


# --- devices?expiring ---
def test_devices_expiring_filter():
    t = today()
    ids = {}
    for label, delta in (("SOON", 3), ("FAR", 30), ("PAST", -2)):
        r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": f"T{label}{TAG}", "name": f"TEST_{label}", "credit": "annual",
                                                                   "expires_at": (t + timedelta(days=delta)).isoformat()})
        if r.status_code == 400 and "crédit" in r.text.lower():
            requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": 3})
            r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": f"T{label}{TAG}", "name": f"TEST_{label}", "credit": "annual",
                                                                       "expires_at": (t + timedelta(days=delta)).isoformat()})
        assert r.status_code == 200, r.text
        ids[label] = r.json()["id"]
        S["devices"].append(r.json()["id"])
    j = requests.get(f"{API}/devices", headers=ADMIN, params={"expiring": "true"}).json()
    got = {d["id"] for d in j["items"]}
    assert ids["SOON"] in got
    assert ids["FAR"] not in got and ids["PAST"] not in got
    for d in j["items"]:
        assert t.isoformat() <= d["expires_at"] <= (t + timedelta(days=5)).isoformat()
    allj = requests.get(f"{API}/devices", headers=ADMIN, params={"q": TAG}).json()
    assert {ids["SOON"], ids["FAR"], ids["PAST"]} <= {d["id"] for d in allj["items"]}


# --- reseller new_password ---
def test_reseller_login():
    r = rlogin()
    assert r.status_code == 200, r.text
    S["rtoken"] = r.json()["token"]


def test_reseller_me_branding():
    r = requests.get(f"{RAPI}/me", headers={"X-LB-Token": S["rtoken"]})
    assert r.status_code == 200 and "branding" in r.json()


def test_reseller_short_password_400():
    r = requests.put(f"{RAPI}/settings", headers={"X-LB-Token": S["rtoken"]}, json={"new_password": "abc"})
    assert r.status_code == 400


def test_reseller_change_password_and_restore():
    h = {"X-LB-Token": S["rtoken"]}
    r = requests.put(f"{RAPI}/settings", headers=h, json={"new_password": "novaSenha9"})
    assert r.status_code == 200, r.text
    assert rlogin("novaSenha9").status_code == 200
    assert rlogin("12345").status_code == 401
    r = requests.put(f"{RAPI}/settings", headers=h, json={"new_password": "12345"})
    assert r.status_code == 200
    assert rlogin("12345").status_code == 200
