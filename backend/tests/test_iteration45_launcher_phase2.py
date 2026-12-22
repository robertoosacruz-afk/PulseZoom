# Launcher Box Phase 2: static Pix (tv_mode), manual payment, device report, launcher self-update, Asaas credit buy branching.
# Needs ADMIN_TOKEN env (seed_test_session.py). Run with -n 0 (order dependent). Restores settings/admin cfg at the end.
import os
import secrets

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
RAPI = f"{BASE_URL}/api/launcher-r"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
TAG = secrets.token_hex(3).upper()
S = {}


def crc16(s: str) -> str:
    crc = 0xFFFF
    for ch in s.encode():
        crc ^= ch << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if crc & 0x8000 else crc << 1
            crc &= 0xFFFF
    return f"{crc:04X}"


def tlv(payload: str) -> dict:
    out, i = {}, 0
    while i < len(payload):
        k, n = payload[i:i + 2], int(payload[i + 2:i + 4])
        out[k] = payload[i + 4:i + 4 + n]
        i += 4 + n
    return out


@pytest.fixture(scope="module", autouse=True)
def restore():
    S["settings0"] = requests.get(f"{API}/settings", headers=ADMIN).json()
    S["admin0"] = requests.get(f"{API}/admin", headers=ADMIN).json()
    S["w0"] = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": 2})
    yield
    s0 = S["settings0"]
    requests.put(f"{API}/settings", headers=ADMIN, json={"profile": s0["profile"], "billing": {"tv_mode": s0["billing"]["tv_mode"]}})
    a0 = S["admin0"]
    requests.put(f"{API}/admin", headers=ADMIN, json={"buy_asaas": a0["buy_asaas"], "buy_enabled": a0["buy_enabled"], "launcher": a0["launcher"]})
    for did in S.get("devices", []):
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    if S.get("plan"):
        requests.delete(f"{API}/plans/{S['plan']}", headers=ADMIN)
    w1 = requests.get(f"{API}/me", headers=ADMIN).json()["balance"]
    if w1["annual"] != S["w0"]["annual"]:
        requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": S["w0"]["annual"] - w1["annual"]})


def set_mode(mode):
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"billing": {"tv_mode": mode}})
    assert r.status_code == 200, r.text
    return r.json()


# --- settings: city + tv_mode ---
def test_settings_city_and_tv_mode_persist():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"city": "São Paulo", "pix": "roberto@pulsezoom.online", "store": "Pulse Zoom"},
                                                             "billing": {"tv_mode": "pix_key"}})
    assert r.status_code == 200
    g = requests.get(f"{API}/settings", headers=ADMIN).json()
    assert g["profile"]["city"] == "São Paulo"
    assert g["billing"]["tv_mode"] == "pix_key"


def test_settings_invalid_tv_mode_ignored():
    j = set_mode("bogus")
    assert j["billing"]["tv_mode"] == "pix_key"
    j = set_mode(123)
    assert j["billing"]["tv_mode"] == "pix_key"


# --- public device config: pix_static / can_pay ---
def test_device_pix_static_pix_key_mode():
    d = requests.get(f"{API}/company_1/device/F2TEST01").json()
    assert d["can_pay"] is False
    ps = d["pix_static"]
    assert ps and ps["key"] == "roberto@pulsezoom.online" and ps["amount_cents"] == 2990
    p = ps["payload"]
    assert p[-8:-4] == "6304" and p[-4:] == crc16(p[:-4])
    t = tlv(p)
    assert t["00"] == "01" and t["53"] == "986" and t["54"] == "29.90" and t["58"] == "BR"
    assert t["60"] == "SAO PAULO" and t["59"] == "PULSE ZOOM"
    assert tlv(t["26"]) == {"00": "br.gov.bcb.pix", "01": "roberto@pulsezoom.online"}
    assert tlv(t["62"])["05"] == "F2TEST01"


def test_device_pix_static_auto_mode_none():
    set_mode("auto")
    d = requests.get(f"{API}/company_1/device/F2TEST01").json()
    assert d["pix_static"] is None
    assert d["can_pay"] is False  # no provider configured in preview


def test_device_pix_static_both_mode():
    set_mode("both")
    d = requests.get(f"{API}/company_1/device/f2-test01").json()  # normalized code
    assert d["pix_static"] and d["pix_static"]["amount_cents"] == 2990


def test_pay_400_when_pix_key():
    set_mode("pix_key")
    r = requests.post(f"{API}/company_1/device/F2TEST01/pay")
    assert r.status_code == 400
    assert "chave Pix" in r.json()["detail"]
    set_mode("both")
    r = requests.post(f"{API}/company_1/device/F2TEST01/pay")
    assert r.status_code == 400 and "não configurado" in r.json()["detail"]


def test_pix_static_none_without_pix_key():
    r = requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"pix": ""}})
    assert r.status_code == 200
    d = requests.get(f"{API}/company_1/device/F2TEST01").json()
    assert d["pix_static"] is None
    requests.put(f"{API}/settings", headers=ADMIN, json={"profile": {"pix": "roberto@pulsezoom.online"}})


# --- manual payment ---
def test_manual_paid_adds_days_and_unblocks():
    r = requests.post(f"{API}/plans", headers=ADMIN, json={"name": f"TEST_p_{TAG}", "price_cents": 1500, "days": 30, "charge_mode": "add_current"})
    assert r.status_code == 200, r.text
    S["plan"] = r.json()["id"]
    code = f"TT{TAG}"
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": code, "name": f"TEST_dev_{TAG}", "plan_id": S["plan"]})
    assert r.status_code == 200, r.text
    dv = r.json()
    S.setdefault("devices", []).append(dv["id"])
    S["dev"], S["code"] = dv["id"], code
    exp0 = dv.get("expires_at")
    requests.post(f"{API}/devices/{dv['id']}/action", headers=ADMIN, json={"action": "block"})
    r = requests.post(f"{API}/devices/{dv['id']}/action", headers=ADMIN, json={"action": "paid"})
    assert r.status_code == 200, r.text
    exp = r.json()["expires_at"]
    from datetime import date, timedelta
    base = max(date.fromisoformat(exp0), date.today()) if exp0 else date.today()
    assert date.fromisoformat(exp) - base in (timedelta(days=30), timedelta(days=29), timedelta(days=31)), (exp0, exp)
    pub = requests.get(f"{API}/company_1/device/{code}").json()
    assert pub["status"] == "active" and pub["expires_at"] == exp
    logs = requests.get(f"{API}/devices/{dv['id']}/logs", headers=ADMIN).json()
    assert any("Baixa manual" in x.get("detail", "") for x in logs)


def test_manual_paid_without_plan_400():
    code = f"TN{TAG}"
    r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": code, "name": f"TEST_np_{TAG}"})
    assert r.status_code == 200, r.text
    S["devices"].append(r.json()["id"])
    r2 = requests.post(f"{API}/devices/{r.json()['id']}/action", headers=ADMIN, json={"action": "paid"})
    assert r2.status_code == 400 and "plano" in r2.json()["detail"]


# --- device report ---
def test_device_report_stores_box():
    body = {"launcher_version": "2.0.1", "launcher_code": 21, "android": "13", "sdk": 33, "model": "TEST X96",
            "apps": [{"package": "com.a", "version": "1.0", "code": 3}, {"bad": 1}, "x"]}
    r = requests.post(f"{API}/company_1/device/{S['code']}/report", json=body)
    assert r.status_code == 200, r.text
    devs = requests.get(f"{API}/devices?q={S['code']}", headers=ADMIN).json()
    items = devs["items"] if isinstance(devs, dict) else devs
    d = next(x for x in items if x["id"] == S["dev"])
    assert d["box"]["launcher_version"] == "2.0.1" and d["box"]["model"] == "TEST X96" and d["box"]["android"] == "13"
    assert d["box"]["apps"] == [{"package": "com.a", "version": "1.0", "code": 3}]


def test_device_report_unknown_404():
    r = requests.post(f"{API}/company_1/device/NOPE{TAG}/report", json={"model": "x"})
    assert r.status_code == 404


def test_device_report_bad_int_not_500():
    r = requests.post(f"{API}/company_1/device/{S['code']}/report", json={"sdk": "abc"})
    assert r.status_code < 500, f"non-numeric sdk -> {r.status_code}"


# --- launcher self-update ---
def test_launcher_unknown_apk_400():
    r = requests.put(f"{API}/admin", headers=ADMIN, json={"launcher": {"apk_file_id": "nope-" + TAG, "version_code": 5}})
    assert r.status_code == 400 and "APK da launcher" in r.json()["detail"]


def test_launcher_upload_and_public_update():
    raw = b"PK\x03\x04" + os.urandom(2048)
    up = requests.post(f"{API}/apk-upload", headers=ADMIN, json={"filename": "TEST_launcher.apk", "size": len(raw)}).json()
    cs = up["chunk_size"]
    for i in range(-(-len(raw) // cs)):
        c = requests.put(f"{BASE_URL}/api/uploads/{up['upload_id']}/chunks/{i}", headers={**ADMIN, "Content-Type": "application/octet-stream"}, data=raw[i * cs:(i + 1) * cs])
        assert c.status_code == 200, c.text
    f = requests.post(f"{API}/apk", headers=ADMIN, data={"upload_id": up["upload_id"]})
    assert f.status_code == 200, f.text
    j = f.json()
    assert "version_code" in j and j["version_code"] == 0
    r = requests.put(f"{API}/admin", headers=ADMIN, json={"launcher": {"apk_file_id": j["apk_file_id"], "version": "9.9", "version_code": 99, "notes": "TEST notes"}})
    assert r.status_code == 200, r.text
    assert r.json()["launcher"]["updated_at"]
    u = requests.get(f"{API}/company_1/launcher-update").json()
    assert u["version_code"] == 99 and u["version"] == "9.9" and u["notes"] == "TEST notes"
    assert u["url"].endswith(f"/api/launcher/company_1/img/{j['apk_file_id']}")
    dl = requests.get(u["url"])
    assert dl.status_code == 200 and dl.content == raw


def test_launcher_update_null_when_none():
    r = requests.put(f"{API}/admin", headers=ADMIN, json={"launcher": {"apk_file_id": None}})
    assert r.status_code == 200
    u = requests.get(f"{API}/company_1/launcher-update").json()
    assert u["url"] is None and u["version_code"] == 0


def test_launcher_bad_version_code_not_500():
    r = requests.put(f"{API}/admin", headers=ADMIN, json={"launcher": {"version_code": "abc"}})
    assert r.status_code < 500, f"non-numeric version_code -> {r.status_code}"


def test_item_accepts_version_code():
    r = requests.post(f"{API}/items", headers=ADMIN, json={"kind": "app", "name": f"TEST_vc_{TAG}", "package": "com.test.vc", "version": "1.2", "version_code": 12, "source": "manual"})
    assert r.status_code == 200, r.text
    iid = r.json()["id"]
    it = next(x for x in requests.get(f"{API}/items", headers=ADMIN).json() if x["id"] == iid)
    assert it["version_code"] == 12
    requests.delete(f"{API}/items/{iid}", headers=ADMIN)


# --- buy providers / Asaas ---
def test_buy_providers_and_asaas_branch():
    requests.put(f"{API}/admin", headers=ADMIN, json={"buy_asaas": True, "buy_enabled": False})
    assert requests.get(f"{API}/me", headers=ADMIN).json()["buy_providers"] == []  # no root asaas_key in preview
    requests.put(f"{API}/admin", headers=ADMIN, json={"buy_enabled": True})
    assert requests.get(f"{API}/me", headers=ADMIN).json()["buy_providers"] == ["mp"]
    lg = requests.post(f"{RAPI}/login", json={"company": "company_1", "username": "revteste1", "password": "12345"})
    assert lg.status_code == 200, lg.text
    rt = {"X-LB-Token": lg.json()["token"]}
    me = requests.get(f"{RAPI}/me", headers=rt).json()
    assert me["buy_providers"] == ["mp"]
    r = requests.post(f"{RAPI}/credits/buy", headers=rt, json={"plan": "annual", "qty": 1, "provider": "asaas", "cpf": "12345678901"})
    assert r.status_code == 400 and "indisponível" in r.json()["detail"]
    requests.put(f"{API}/admin", headers=ADMIN, json={"buy_asaas": True, "buy_enabled": False})
