# Iteration 47: TV blue screen (unknown device), Liberar teste (trial), trial->activation conversion, admin trial cfg, seed-default + seeded data.
# Needs ADMIN_TOKEN and MEMBER_TOKEN env (seed_test_session.py). Run with -n 0 (order dependent). Deletes only devices it creates.
import os
import secrets
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
MEMBER = {"Authorization": f"Bearer {os.environ.get('MEMBER_TOKEN')}"}
ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
S = {"devices": [], "credits_added": 0}


def code():
    return "T" + "".join(secrets.choice(ABC) for _ in range(8))


def cfg(c):
    return requests.get(f"{API}/company_1/device/{c}")


def find_dev(c):
    items = requests.get(f"{API}/devices", headers=ADMIN, params={"q": c}).json()["items"]
    return [d for d in items if d["code"] == c]


@pytest.fixture(scope="module", autouse=True)
def restore():
    S["admin0"] = requests.get(f"{API}/admin", headers=ADMIN).json()
    S["bal0"] = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    yield
    for did in S["devices"]:
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    a0 = S["admin0"]
    requests.put(f"{API}/admin", headers=ADMIN, json={"trial_enabled": a0["trial_enabled"], "trial_hours": a0["trial_hours"]})
    bal = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    diff = S["bal0"]["annual"] - bal["annual"]
    if diff:
        requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": diff})


# --- Blue screen config for an unregistered code
def test_unknown_device_config_and_waiting():
    c = code()
    r = cfg(c)
    assert r.status_code == 200
    d = r.json()
    assert d["status"] == "unknown" and d["code"] == c
    assert "name" in d["brand"]
    assert d["trial"]["available"] is True and d["trial"]["hours"] == S["admin0"]["trial_hours"]
    w = requests.get(f"{API}/waiting-devices", headers=ADMIN).json()
    assert c in [x["code"] for x in w]
    S["unknown"] = c


# --- Liberar teste: creates TESTE device, then 400 on second call
def test_trial_creates_device():
    c = code()
    cfg(c)
    r = requests.post(f"{API}/company_1/device/{c}/trial")
    assert r.status_code == 200, r.text
    devs = find_dev(c)
    assert len(devs) == 1
    d = devs[0]
    S["devices"].append(d["id"])
    S["trial_code"], S["trial_id"] = c, d["id"]
    assert d["trial"] is True and d["owner"] == "root"
    lays = {x["id"]: x["name"] for x in requests.get(f"{API}/layouts", headers=ADMIN).json()}
    assert lays.get(d["layout_id"], "").lower() in ("padrao", "padrão")
    print("trial expires_at", d["expires_at"], "today BRT", datetime.now(ZoneInfo("America/Sao_Paulo")).date())
    tomorrow = (datetime.now(ZoneInfo("America/Sao_Paulo")).date() + timedelta(days=1)).isoformat()
    assert d["expires_at"] == tomorrow
    t = cfg(c).json()
    assert t["status"] == "active" and t["layout"]["name"].lower() in ("padrao", "padrão")
    assert c not in [x["code"] for x in requests.get(f"{API}/waiting-devices", headers=ADMIN).json()]
    r2 = requests.post(f"{API}/company_1/device/{c}/trial")
    assert r2.status_code == 400


def test_trial_after_delete_is_refused():
    c = code()
    assert requests.post(f"{API}/company_1/device/{c}/trial").status_code == 200
    did = find_dev(c)[0]["id"]
    assert requests.delete(f"{API}/devices/{did}", headers=ADMIN).status_code == 200
    u = cfg(c).json()
    assert u["status"] == "unknown" and u["trial"]["available"] is False
    r = requests.post(f"{API}/company_1/device/{c}/trial")
    assert r.status_code == 400 and "já foi usado" in r.json()["detail"]


def test_trial_invalid_code():
    assert requests.post(f"{API}/company_1/device/A-/trial").status_code == 400
    assert requests.post(f"{API}/company_x_nope/device/{code()}/trial").status_code == 404


# --- Panel activation of a trial code converts the same device
def test_activation_converts_trial():
    assert requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": 2}).status_code == 200
    b0 = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"]
    c, tid = S["trial_code"], S["trial_id"]
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": c, "name": "TEST_Cliente Conv", "credit": "annual"})
    assert r.status_code == 200, r.text
    assert r.json()["id"] == tid and r.json()["trial"] is False
    devs = find_dev(c)
    assert len(devs) == 1 and devs[0]["id"] == tid and devs[0]["trial"] is False and devs[0]["name"] == "TEST_Cliente Conv"
    assert requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"] == b0 - 1
    assert cfg(c).json()["status"] == "active"


def test_activation_of_waiting_code():
    c = S["unknown"]
    b0 = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"]
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": c, "name": "TEST_Cliente Novo", "credit": "annual"})
    assert r.status_code == 200, r.text
    S["devices"].append(r.json()["id"])
    assert requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"] == b0 - 1
    assert cfg(c).json()["status"] == "active"
    assert c not in [x["code"] for x in requests.get(f"{API}/waiting-devices", headers=ADMIN).json()]
    # duplicate activation refused
    assert requests.post(f"{API}/devices", headers=ADMIN, json={"code": c, "name": "x", "credit": "annual"}).status_code == 400


# --- Admin trial config
def test_admin_trial_toggle():
    a = requests.get(f"{API}/admin", headers=ADMIN).json()
    assert "trial_enabled" in a and "trial_hours" in a
    r = requests.put(f"{API}/admin", headers=ADMIN, json={"trial_enabled": False, "trial_hours": 48})
    assert r.status_code == 200 and r.json()["trial_enabled"] is False and r.json()["trial_hours"] == 48
    g = requests.get(f"{API}/admin", headers=ADMIN).json()
    assert g["trial_enabled"] is False and g["trial_hours"] == 48
    assert g["limits"] == S["admin0"]["limits"]  # other fields untouched
    c = code()
    assert cfg(c).json()["trial"]["available"] is False
    r = requests.post(f"{API}/company_1/device/{c}/trial")
    assert r.status_code == 400 and "desativado" in r.json()["detail"].lower()
    requests.put(f"{API}/admin", headers=ADMIN, json={"trial_enabled": True, "trial_hours": 48})
    assert cfg(c).json()["trial"] == {"available": True, "hours": 48}
    requests.put(f"{API}/admin", headers=ADMIN, json={"trial_enabled": S["admin0"]["trial_enabled"], "trial_hours": S["admin0"]["trial_hours"]})


def test_admin_member_forbidden():
    assert requests.get(f"{API}/admin", headers=MEMBER).status_code == 403
    assert requests.post(f"{API}/seed-default", headers=MEMBER).status_code == 403
    assert requests.post(f"{API}/seed-default").status_code in (401, 403)


# --- Seed default idempotent + seeded data
def test_seed_default_idempotent():
    lim0 = requests.get(f"{API}/admin", headers=ADMIN).json()["limits"]
    print("limits before seed", lim0)
    r = requests.post(f"{API}/seed-default", headers=ADMIN, timeout=120)
    assert r.status_code == 200, r.text
    print("first call created", r.json()["created"])
    r2 = requests.post(f"{API}/seed-default", headers=ADMIN, timeout=120)
    assert r2.status_code == 200 and r2.json()["created"] == []


def test_seeded_data():
    items = requests.get(f"{API}/items", headers=ADMIN).json()
    apps = {i["name"]: i for i in items if i["kind"] == "app" and i["owner"] == "root"}
    for n, v in [("BABUTV", "11.9.0"), ("BLADETV", "11.8.0"), ("IBO REVENDA", "5.0"), ("UNIPLAY", "11.9.0"), ("UNITV", "4.23.0"), ("WPLAY", "12.1.2")]:
        assert n in apps and apps[n]["version"] == v, n
    banners = {i["name"] for i in items if i["kind"] == "banner"}
    assert {"PLANOS", "INDIQUE E GANHE", "GANHE UM PIX", "PROMOÇÃO"} <= banners
    plans = {p["name"]: p for p in requests.get(f"{API}/plans", headers=ADMIN).json()}
    for n, c, dd in [("Mensal", 3500, 30), ("Trimestral", 10500, 120), ("Semestral", 17500, 180), ("Anual", 30000, 365)]:
        assert plans[n]["price_cents"] == c and plans[n]["days"] == dd and plans[n]["charge_mode"] == "add_current", n
    lay = [x for x in requests.get(f"{API}/layouts", headers=ADMIN).json() if x["name"] == "Padrao"][0]
    assert lay["banner_pos"] == "right"
    # TV config of a device on Padrao
    c = code()
    assert requests.post(f"{API}/company_1/device/{c}/trial").status_code == 200
    S["devices"].append(find_dev(c)[0]["id"])
    t = cfg(c).json()["layout"]
    assert [a["name"] for a in t["main"]] == ["BLADETV", "UNIPLAY"]
    assert [a["name"] for a in t["apps"]] == ["UNITV", "WPLAY", "BABUTV", "YouTube", "PremiumTube"]
    assert len(t["banners"]) == 4 and t["banner_pos"] == "right"
    img = requests.get(t["banners"][0]["icon"])
    assert img.status_code == 200 and img.headers["content-type"].startswith("image/")
