# Launcher Box Fase 1: admin panel (/api/launcher), reseller panel (/api/launcher-r, X-LB-Token) and public TV endpoints.
# Needs ADMIN_TOKEN / MEMBER_TOKEN env (from /app/scripts/seed_test_session.py). Creates only TEST_/ZZT data and cleans by id.
import os
import secrets
from datetime import date, timedelta

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
RAPI = f"{BASE_URL}/api/launcher-r"
PUB = f"{API}/company_1"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
MEMBER = {"Authorization": f"Bearer {os.environ.get('MEMBER_TOKEN')}"}
TAG = secrets.token_hex(3).upper()
S = {"items": [], "layouts": [], "themes": [], "plans": [], "devices": [], "resellers": [], "notes": [], "rdevices": []}


def code(n):
    return f"ZZT{TAG}{n}"


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    w0 = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    yield
    w1 = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    for plan in ("annual", "two_years"):  # credits spent by the tests go back to the root wallet
        if w0[plan] != w1[plan]:
            requests.post(f"{API}/credits", headers=ADMIN, json={"plan": plan, "qty": w0[plan] - w1[plan]})
    for did in S["devices"]:
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    for nid in S["notes"]:
        requests.delete(f"{API}/notifications/{nid}", headers=ADMIN)
    for lid in S["layouts"]:
        requests.delete(f"{API}/layouts/{lid}", headers=ADMIN)
    for iid in S["items"]:
        requests.delete(f"{API}/items/{iid}", headers=ADMIN)
    for p, k in (("themes", "themes"), ("plans", "plans")):
        for oid in S[k]:
            requests.delete(f"{API}/{p}/{oid}", headers=ADMIN)
    for rid in S["resellers"]:
        rv = next((x for x in requests.get(f"{API}/resellers", headers=ADMIN).json() if x["id"] == rid), None)
        if rv:
            for plan in ("annual", "two_years"):
                if rv.get(plan):
                    requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": plan, "qty": -rv[plan]})
            requests.delete(f"{API}/resellers/{rid}", headers=ADMIN)


# --- auth / me ---
def test_unauth_401():
    assert requests.get(f"{API}/me").status_code in (401, 403)
    assert requests.get(f"{RAPI}/me").status_code == 401


def test_me_admin():
    r = requests.get(f"{API}/me", headers=ADMIN)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["kind"] == "root" and d["is_admin"] is True and "balance" in d and d["limits"]["layouts"] >= 1


def test_summary():
    d = requests.get(f"{API}/summary", headers=ADMIN).json()
    for k in ("balance", "devices", "active", "expired", "blocked", "expiring", "resellers", "layouts", "apps", "limits"):
        assert k in d


# --- catalog ---
def test_items_crud_all_kinds():
    for kind in ("app", "banner", "background", "link", "drawer"):
        body = {"kind": kind, "name": f"TEST_{kind}_{TAG}", "package": "com.test.app" if kind == "app" else "", "source": "package" if kind == "app" else "",
                "link": "https://example.com" if kind == "link" else ""}
        r = requests.post(f"{API}/items", headers=ADMIN, json=body)
        assert r.status_code == 200, r.text
        S["items"].append(r.json()["id"])
        S[kind] = r.json()["id"]
    r = requests.put(f"{API}/items/{S['drawer']}", headers=ADMIN, json={"kind": "drawer", "name": f"TEST_drawer2_{TAG}", "item_ids": [S["app"]]})
    assert r.status_code == 200
    got = {i["id"]: i for i in requests.get(f"{API}/items", headers=ADMIN).json()}
    assert got[S["drawer"]]["name"] == f"TEST_drawer2_{TAG}" and got[S["drawer"]]["item_ids"] == [S["app"]]
    assert requests.post(f"{API}/items", headers=ADMIN, json={"kind": "bogus", "name": "x"}).status_code == 422


def test_themes_plans_crud():
    r = requests.post(f"{API}/themes", headers=ADMIN, json={"name": f"TEST_theme_{TAG}", "select": "#FF0000"})
    assert r.status_code == 200
    S["themes"].append(r.json()["id"])
    assert requests.put(f"{API}/themes/{r.json()['id']}", headers=ADMIN, json={"name": f"TEST_theme2_{TAG}", "select": "#FF0000"}).status_code == 200
    assert any(t["name"] == f"TEST_theme2_{TAG}" for t in requests.get(f"{API}/themes", headers=ADMIN).json())
    r = requests.post(f"{API}/plans", headers=ADMIN, json={"name": f"TEST_plan_{TAG}", "price_cents": 3000, "days": 30})
    assert r.status_code == 200
    S["plans"].append(r.json()["id"])
    S["plan"] = r.json()["id"]
    assert requests.post(f"{API}/plans", headers=ADMIN, json={"name": "x", "price_cents": -1, "days": 30}).status_code == 422


def test_layouts_crud_copy():
    body = {"name": f"TEST_layout_{TAG}", "main_ids": [S["app"]], "app_ids": [S["drawer"], S["link"]], "banner_ids": [S["banner"]],
            "background_id": S["background"], "theme_id": S["themes"][0], "release_ids": [S["link"]]}
    r = requests.post(f"{API}/layouts", headers=ADMIN, json=body)
    assert r.status_code == 200, r.text
    S["layout"] = r.json()["id"]
    S["layouts"].append(S["layout"])
    c = requests.post(f"{API}/layouts/{S['layout']}/copy", headers=ADMIN)
    assert c.status_code == 200 and c.json()["name"].endswith("(cópia)")
    S["layouts"].append(c.json()["id"])
    assert requests.put(f"{API}/layouts/{c.json()['id']}", headers=ADMIN, json={**body, "name": f"TEST_layoutB_{TAG}"}).status_code == 200
    names = [x["name"] for x in requests.get(f"{API}/layouts", headers=ADMIN).json()]
    assert f"TEST_layoutB_{TAG}" in names
    assert requests.post(f"{API}/layouts", headers=ADMIN, json={**body, "main_ids": ["a", "b", "c", "d"]}).status_code == 422


# --- devices ---
def test_device_needs_credit_and_create():
    bal = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"]
    if bal == 0:
        r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": code("A"), "credit": "annual"})
        assert r.status_code == 400 and "Sem créditos" in r.json()["detail"]
    assert requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": 6}).status_code == 200
    assert requests.post(f"{API}/credits", headers=MEMBER, json={"plan": "annual", "qty": 1}).status_code == 403
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": code("A").lower(), "name": "TEST_dev", "layout_id": S["layout"], "plan_id": S["plan"], "credit": "annual"})
    assert r.status_code == 200, r.text
    d = r.json()
    S["devices"].append(d["id"])
    S["dev"] = d["id"]
    assert d["code"] == code("A") and d["expires_at"] == (date.today() + timedelta(days=30)).isoformat()
    assert requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"] == bal + 6 - 1
    dup = requests.post(f"{API}/devices", headers=ADMIN, json={"code": code("A"), "credit": "annual"})
    assert dup.status_code == 400


def test_devices_list_search_and_regex_safety():
    d = requests.get(f"{API}/devices", headers=ADMIN, params={"q": code("A"), "page": 1}).json()
    assert d["total"] == 1 and d["items"][0]["state"] == "active" and "warn" in d["items"][0]
    r = requests.get(f"{API}/devices", headers=ADMIN, params={"q": "(["})
    assert r.status_code == 200, f"regex special chars -> {r.status_code}"


def test_device_edit_renew_actions_logs():
    did = S["dev"]
    r = requests.put(f"{API}/devices/{did}", headers=ADMIN, json={"code": code("A"), "name": "TEST_dev2", "layout_id": S["layout"], "plan_id": S["plan"]})
    assert r.status_code == 200
    rn = requests.post(f"{API}/devices/{did}/renew", headers=ADMIN, json={"credit": "annual"})
    assert rn.status_code == 200 and rn.json()["expires_at"] == (date.today() + timedelta(days=395)).isoformat()
    for act in ("block", "unblock", "reload", "passwords_off", "no_cache"):
        assert requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": act}).status_code == 200, act
    assert requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "nope"}).status_code == 400
    sw = requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "swap", "code": code("B")})
    assert sw.status_code == 200
    logs = requests.get(f"{API}/devices/{did}/logs", headers=ADMIN).json()
    assert len(logs) >= 1


def test_expiry_bad_date_is_400():
    r = requests.post(f"{API}/devices/{S['dev']}/action", headers=ADMIN, json={"action": "expiry", "expires_at": "bad"})
    assert r.status_code == 400, f"invalid expiry date -> {r.status_code}"


def test_renew_bulk():
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": code("C"), "credit": "annual"})
    S["devices"].append(r.json()["id"])
    b = requests.post(f"{API}/devices/renew-bulk", headers=ADMIN, json={"ids": [S["dev"], r.json()["id"]], "credit": "annual"})
    assert b.status_code == 200 and b.json()["renewed"] == 2


# --- public TV ---
def test_tv_unknown_and_active():
    u = requests.get(f"{PUB}/device/ZZNOPE{TAG}").json()
    assert u["status"] == "unknown"
    d = requests.get(f"{PUB}/device/{code('B')}").json()
    assert d["status"] == "active" and d["passwords_off"] is True
    lay = d["layout"]
    assert [x["id"] for x in lay["main"]] == [S["app"]] and len(lay["apps"]) == 2 and len(lay["banners"]) == 1
    drawer = next(x for x in lay["apps"] if x["kind"] == "drawer")
    assert [x["id"] for x in drawer["items"]] == [S["app"]]
    assert lay["theme"]["select"] == "#FF0000"


def test_tv_expired_hides_apps_and_expiring_note():
    did = S["dev"]
    soon = (date.today() + timedelta(days=3)).isoformat()
    assert requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "expiry", "expires_at": soon}).status_code == 200
    d = requests.get(f"{PUB}/device/{code('B')}").json()
    assert d["notifications"][0]["id"] == "expiring" and d["days_left"] == 3
    past = (date.today() - timedelta(days=2)).isoformat()
    requests.post(f"{API}/devices/{did}/action", headers=ADMIN, json={"action": "expiry", "expires_at": past})
    d = requests.get(f"{PUB}/device/{code('B')}").json()
    assert d["status"] == "expired"
    assert d["layout"]["main"] == [] and [x["id"] for x in d["layout"]["apps"]] == [S["link"]]
    p = requests.post(f"{PUB}/device/{code('B')}/pay")
    assert p.status_code == 400 and "não configurado" in p.json()["detail"]


def test_unlock():
    r = requests.post(f"{PUB}/device/{code('B')}/unlock", json={"password": "wrong"})
    assert r.status_code == 200 and r.json()["ok"] is True  # passwords_off active
    assert requests.post(f"{PUB}/device/ZZNOPE{TAG}/unlock", json={"password": "x"}).status_code == 404


def test_notifications():
    for t, tid in (("all", None), ("layout", S["layout"]), ("device", S["dev"])):
        r = requests.post(f"{API}/notifications", headers=ADMIN, json={"subject": f"TEST_n_{t}", "text": "hi", "target": t, "target_id": tid})
        assert r.status_code == 200, r.text
        S["notes"].append(r.json()["id"])
    assert requests.post(f"{API}/notifications", headers=ADMIN, json={"subject": "x", "target": "device"}).status_code == 400
    subs = {n["subject"] for n in requests.get(f"{PUB}/device/{code('B')}").json()["notifications"]}
    assert {"TEST_n_all", "TEST_n_layout", "TEST_n_device"} <= subs
    assert requests.delete(f"{API}/notifications/{S['notes'][0]}", headers=ADMIN).status_code == 200


# --- resellers ---
def test_reseller_create_scope_and_login():
    bal = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"]
    u = f"zzt{TAG.lower()}"
    r = requests.post(f"{API}/resellers", headers=ADMIN, json={"name": f"TEST_rev_{TAG}", "username": u, "password": "12345", "annual": 2})
    assert r.status_code == 200, r.text
    S["rid"] = r.json()["id"]
    S["resellers"].append(S["rid"])
    assert "pw_hash" not in r.json()
    assert requests.get(f"{API}/me", headers=ADMIN).json()["balance"]["annual"] == bal - 2
    assert requests.post(f"{API}/resellers", headers=ADMIN, json={"name": "x", "username": "abc", "password": "12345"}).status_code == 422
    assert requests.post(f"{API}/resellers", headers=ADMIN, json={"name": "x", "username": u, "password": "12345"}).status_code == 400
    assert requests.post(f"{RAPI}/login", json={"company": "company_1", "username": u, "password": "bad12"}).status_code == 401
    lg = requests.post(f"{RAPI}/login", json={"company": "company_1", "username": u.upper(), "password": "12345"})
    assert lg.status_code == 200 and lg.json()["token"]
    S["rtok"] = {"X-LB-Token": lg.json()["token"]}
    me = requests.get(f"{RAPI}/me", headers=S["rtok"]).json()
    assert me["kind"] == "reseller" and me["balance"]["annual"] == 2
    # reseller cannot see root devices/layouts
    devs = requests.get(f"{RAPI}/devices", headers=S["rtok"]).json()
    assert devs["total"] == 0
    assert requests.get(f"{RAPI}/layouts", headers=S["rtok"]).json() == []
    assert requests.post(f"{RAPI}/devices/{S['dev']}/action", headers=S["rtok"], json={"action": "block"}).status_code == 404
    assert requests.put(f"{RAPI}/admin", headers=S["rtok"], json={}).status_code == 403
    assert requests.post(f"{RAPI}/credits", headers=S["rtok"], json={"plan": "annual", "qty": 5}).status_code == 403


def test_reseller_device_and_subreseller():
    t = S["rtok"]
    r = requests.post(f"{RAPI}/devices", headers=t, json={"code": code("R"), "credit": "annual"})
    assert r.status_code == 200, r.text
    S["devices"].append(r.json()["id"])
    sub = requests.post(f"{RAPI}/resellers", headers=t, json={"name": f"TEST_sub_{TAG}", "username": f"zzs{TAG.lower()}", "password": "12345", "annual": 1})
    assert sub.status_code == 200, sub.text
    S["resellers"].insert(0, sub.json()["id"])
    assert requests.get(f"{RAPI}/me", headers=t).json()["balance"]["annual"] == 0
    r2 = requests.post(f"{RAPI}/devices", headers=t, json={"code": code("S"), "credit": "annual"})
    assert r2.status_code == 400 and "Sem créditos" in r2.json()["detail"]
    # deduct from sub returns to reseller
    assert requests.post(f"{RAPI}/resellers/{sub.json()['id']}/credits", headers=t, json={"plan": "annual", "qty": -1}).status_code == 200
    assert requests.get(f"{RAPI}/me", headers=t).json()["balance"]["annual"] == 1
    assert [x["id"] for x in requests.get(f"{RAPI}/resellers", headers=t).json()] == [sub.json()["id"]]
    # root sees reseller device with owner_name
    d = requests.get(f"{API}/devices", headers=ADMIN, params={"q": code("R")}).json()["items"][0]
    assert d["owner_name"] == f"TEST_rev_{TAG}"
    # delete rule: reseller with device cannot be deleted
    assert requests.delete(f"{API}/resellers/{S['rid']}", headers=ADMIN).status_code == 400


def test_reseller_logs_settings_masked():
    t = S["rtok"]
    lg = requests.get(f"{RAPI}/logs", headers=t, params={"kind": "credit_in"}).json()
    assert lg["total"] >= 1 and all(x["kind"] == "credit_in" for x in lg["items"])
    secret = "APP_USR-1234567890-abcdefSECRET9999"
    s = requests.put(f"{RAPI}/settings", headers=t, json={"billing": {"mp_on": True, "mp_token": secret}, "profile": {"store": "TEST_store"}}).json()
    assert s["billing"]["mp_token"] != secret and "••••" in s["billing"]["mp_token"] and s["billing"]["mp_token"].endswith("9999")
    s2 = requests.put(f"{RAPI}/settings", headers=t, json={"billing": {"mp_on": True, "mp_token": s["billing"]["mp_token"]}}).json()
    assert s2["billing"]["mp_token"] == s["billing"]["mp_token"]
    d = requests.get(f"{PUB}/device/{code('R')}").json()
    assert d["seller"]["name"] == "TEST_store"
    requests.put(f"{RAPI}/settings", headers=t, json={"billing": {"mp_on": False, "mp_token": ""}})


def test_block_reseller_401():
    assert requests.patch(f"{API}/resellers/{S['rid']}", headers=ADMIN, json={"blocked": True}).status_code == 200
    assert requests.get(f"{RAPI}/me", headers=S["rtok"]).status_code in (401, 403)
    lg = requests.post(f"{RAPI}/login", json={"company": "company_1", "username": f"zzt{TAG.lower()}", "password": "12345"})
    assert lg.status_code == 403
    requests.patch(f"{API}/resellers/{S['rid']}", headers=ADMIN, json={"blocked": False})


def test_logs_filters_pagination():
    d = requests.get(f"{API}/logs", headers=ADMIN, params={"kind": "recharge", "plan": "annual", "page": 1}).json()
    assert d["total"] >= 3 and len(d["items"]) <= 20 and all(x["kind"] == "recharge" for x in d["items"])
    assert requests.get(f"{API}/logs", headers=ADMIN, params={"by": "("}).status_code == 200


def test_admin_cfg_and_member_403():
    cur = requests.get(f"{API}/admin", headers=ADMIN).json()
    assert cur["limits"]["layouts"] >= 1
    assert requests.put(f"{API}/admin", headers=MEMBER, json=cur).status_code == 403
    r = requests.put(f"{API}/admin", headers=ADMIN, json=cur)
    assert r.status_code == 200 and r.json()["limits"] == cur["limits"]


def test_android_zip():
    r = requests.get(f"{API}/android-project", headers=ADMIN)
    assert r.status_code == 200 and r.content[:2] == b"PK" and len(r.content) > 1000


def test_download_captcha_and_rate_limit():
    d = requests.get(f"{PUB}/download").json()
    c = d["captcha"]
    ok = requests.post(f"{PUB}/default-password", json={"prefix": "TST", "a": c["a"], "b": c["b"], "answer": c["a"] + c["b"], "token": c["token"]})
    if ok.status_code == 429:
        pytest.skip("rate limited from earlier runs")
    assert ok.status_code == 200 and len(ok.json()["password"]) == 7
    bad = requests.post(f"{PUB}/default-password", json={"prefix": "TST", "a": c["a"], "b": c["b"], "answer": 99, "token": c["token"]})
    assert bad.status_code == 400
    codes = [requests.post(f"{PUB}/default-password", json={"prefix": "TST", "a": c["a"], "b": c["b"], "answer": 99, "token": c["token"]}).status_code for _ in range(5)]
    assert 429 in codes
