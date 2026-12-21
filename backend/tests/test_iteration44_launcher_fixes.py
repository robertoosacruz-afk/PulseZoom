# Launcher Box Phase 1 - retest of the iteration_43 fixes (credits rollback, regex escape, expiry 400, swap logs,
# root deduct refund, /launcher-r/admin 403, layout/plan scope 404). Rate limits live in test_iteration44_launcher_ratelimit.py.
# Needs ADMIN_TOKEN env (seed_test_session.py). Run with -n 0 (order dependent). Cleans by id and restores the wallet.
import os
import secrets

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
RAPI = f"{BASE_URL}/api/launcher-r"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
TAG = secrets.token_hex(3).upper()
S = {"devices": [], "rdevices": [], "resellers": [], "layouts": [], "plans": []}


def wallet():
    return requests.get(f"{API}/me", headers=ADMIN).json()["balance"]


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    w0 = wallet()
    yield
    rt = S.get("rtok")
    for did in S["rdevices"]:
        requests.delete(f"{RAPI}/devices/{did}", headers=rt)
    for did in S["devices"]:
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    for rid in S["resellers"]:
        rv = next((x for x in requests.get(f"{API}/resellers", headers=ADMIN).json() if x["id"] == rid), None)
        if rv:
            for plan in ("annual", "two_years"):
                if rv.get(plan):
                    requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": plan, "qty": -rv[plan]})
            requests.delete(f"{API}/resellers/{rid}", headers=ADMIN)
    for lid in S["layouts"]:
        requests.delete(f"{API}/layouts/{lid}", headers=ADMIN)
    for pid in S["plans"]:
        requests.delete(f"{API}/plans/{pid}", headers=ADMIN)
    w1 = wallet()
    for plan in ("annual", "two_years"):
        if w0[plan] != w1[plan]:
            requests.post(f"{API}/credits", headers=ADMIN, json={"plan": plan, "qty": w0[plan] - w1[plan]})
    print("wallet before", w0, "after", w1, "restored", wallet())


def test_prepare_wallet():
    # give the root wallet 3 annual credits, two_years must be 0 for the rollback check
    w = wallet()
    if w["two_years"]:
        pytest.skip("wallet has two_years credits; rollback scenario needs 0")
    assert requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": 3}).status_code == 200
    assert wallet()["annual"] == w["annual"] + 3


# --- reseller creation credit rollback ---
def test_reseller_create_missing_two_years_keeps_annual():
    w = wallet()
    r = requests.post(f"{API}/resellers", headers=ADMIN, json={"name": f"TEST_rb_{TAG}", "username": f"zzrb{TAG.lower()}",
                                                                 "password": "12345", "annual": 1, "two_years": 1})
    assert r.status_code == 400, r.text
    assert "2 anos" in r.json()["detail"]
    assert wallet()["annual"] == w["annual"], "annual credit consumed on failed creation"
    assert not any(x["username"] == f"zzrb{TAG.lower()}" for x in requests.get(f"{API}/resellers", headers=ADMIN).json())


def test_reseller_create_writes_credit_in_log():
    w = wallet()
    u = f"zzc{TAG.lower()}"
    r = requests.post(f"{API}/resellers", headers=ADMIN, json={"name": f"TEST_cr_{TAG}", "username": u, "password": "12345", "annual": 1})
    assert r.status_code == 200, r.text
    S["rid"] = r.json()["id"]
    S["resellers"].append(S["rid"])
    assert wallet()["annual"] == w["annual"] - 1
    lg = requests.post(f"{RAPI}/login", json={"company": "company_1", "username": u, "password": "12345"})
    assert lg.status_code == 200, lg.text
    S["rtok"] = {"X-LB-Token": lg.json()["token"]}
    logs = requests.get(f"{RAPI}/logs?kind=credit_in", headers=S["rtok"]).json()["items"]
    assert any("iniciais" in x["detail"] and x.get("credits") == 1 for x in logs), logs


# --- regex escape ---
@pytest.mark.parametrize("q", ["(", "[", "([", "*", "\\"])
def test_devices_search_special_chars(q):
    r = requests.get(f"{API}/devices", headers=ADMIN, params={"q": q})
    assert r.status_code == 200, r.text
    assert "items" in r.json()


@pytest.mark.parametrize("by", ["(", "[", "+"])
def test_logs_by_special_chars(by):
    r = requests.get(f"{API}/logs", headers=ADMIN, params={"by": by})
    assert r.status_code == 200, r.text


# --- device expiry / swap logs ---
def test_device_expiry_bad_date_and_swap_logs():
    c = f"ZZX{TAG}1"
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": c, "name": f"TEST_dev_{TAG}"})
    assert r.status_code == 200, r.text
    did = r.json()["id"]
    S["devices"].append(did)
    for bad in ("bad", "", "2026-13-40"):
        e = requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "expiry", "expires_at": bad})
        assert e.status_code == 400 and e.json()["detail"] == "Data inválida", (bad, e.status_code, e.text)
    ok = requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "expiry", "expires_at": "2027-05-01"})
    assert ok.status_code == 200
    before = requests.get(f"{API}/devices/{did}/logs", headers=ADMIN).json()
    assert len(before) >= 2
    sw = requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "swap", "code": f"ZZY{TAG}2"})
    assert sw.status_code == 200, sw.text
    after = requests.get(f"{API}/devices/{did}/logs", headers=ADMIN).json()
    ids_after = {x["id"] for x in after}
    assert all(x["id"] in ids_after for x in before), "earlier logs lost after swap"
    assert any("Trocou" in x["detail"] for x in after)
    assert any("Cadastrou" in x["detail"] for x in after)


# --- root deduct refund ---
def test_root_deduct_returns_to_wallet():
    rid = S["rid"]
    w = wallet()
    r = requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": -1})
    assert r.status_code == 200, r.text
    assert wallet()["annual"] == w["annual"] + 1
    rv = next(x for x in requests.get(f"{API}/resellers", headers=ADMIN).json() if x["id"] == rid)
    assert rv["annual"] == 0
    # put 1 back for the device scope tests (admin adds for free)
    assert requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": 1}).status_code == 200


# --- reseller admin 403 ---
def test_reseller_get_admin_403():
    r = requests.get(f"{RAPI}/admin", headers=S["rtok"])
    assert r.status_code == 403, r.text
    assert requests.get(f"{API}/admin", headers=ADMIN).status_code == 200


# --- scope checks on layout_id / plan_id ---
def test_reseller_device_foreign_layout_plan_404():
    lay = requests.post(f"{API}/layouts", headers=ADMIN, json={"name": f"TEST_lay_{TAG}"})
    assert lay.status_code == 200, lay.text
    S["layouts"].append(lay.json()["id"])
    pl = requests.post(f"{API}/plans", headers=ADMIN, json={"name": f"TEST_pl_{TAG}", "price_cents": 100, "days": 30})
    assert pl.status_code == 200, pl.text
    S["plans"].append(pl.json()["id"])
    rt = S["rtok"]
    bal0 = requests.get(f"{RAPI}/me", headers=rt).json()["balance"]["annual"]
    for extra in ({"layout_id": lay.json()["id"]}, {"plan_id": pl.json()["id"]}):
        r = requests.post(f"{RAPI}/devices", headers=rt, json={"code": f"ZZR{TAG}9", "name": "TEST_r", **extra})
        if r.status_code == 200:
            S["rdevices"].append(r.json()["id"])
        assert r.status_code == 404, (extra, r.status_code, r.text)
    assert requests.get(f"{RAPI}/me", headers=rt).json()["balance"]["annual"] == bal0, "credit spent on rejected device"
    ok = requests.post(f"{RAPI}/devices", headers=rt, json={"code": f"ZZR{TAG}8", "name": "TEST_r"})
    assert ok.status_code == 200, ok.text
    S["rdevices"].append(ok.json()["id"])
    for extra in ({"layout_id": lay.json()["id"]}, {"plan_id": pl.json()["id"]}):
        p = requests.put(f"{RAPI}/devices/{ok.json()['id']}", headers=rt, json={"code": f"ZZR{TAG}8", "name": "TEST_r", **extra})
        assert p.status_code == 404, (extra, p.status_code, p.text)


def test_reseller_search_special_chars():
    assert requests.get(f"{RAPI}/devices", headers=S["rtok"], params={"q": "("}).status_code == 200
