# Launcher Box module (/api/launcher): files, items, layouts, devices, credits, resellers, logs, public TV Box endpoint.
# Needs ADMIN_TOKEN / MEMBER_TOKEN env (from /app/scripts/seed_test_session.py). Creates only ZZT* data and cleans it.
import io
import os
import struct
import sys
import zlib
from datetime import date, timedelta

import pytest
import requests

sys.path.insert(0, "/app/backend")
import core  # noqa: E402,F401  (loads env for direct Mongo access)
from pymongo import MongoClient  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api/launcher"
ADMIN = {"Authorization": f"Bearer {os.environ.get('ADMIN_TOKEN')}"}
MEMBER = {"Authorization": f"Bearer {os.environ.get('MEMBER_TOKEN')}"}
MDB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TODAY = date.today()
REC_ID = "b1275404-3831-4ec0-8213-3ede0c926257"  # existing open plan receivable (temporarily backdated, restored)
REC_CLIENT = "5710fda0-5035-4927-89f3-6f6b04d6f8ce"


def png_bytes():
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    raw = b"\x00\xff\x00\x00"
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


S = {"items": [], "layouts": [], "devices": [], "resellers": []}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    w0 = requests.get(f"{API}/summary", headers=ADMIN).json()["wallet"]
    rec0 = MDB.gestao_receivables.find_one({"_id": REC_ID}, {"due_date": 1})
    S["w0"] = w0
    yield
    if rec0:
        MDB.gestao_receivables.update_one({"_id": REC_ID}, {"$set": {"due_date": rec0["due_date"]}})
    for did in S["devices"]:
        requests.delete(f"{API}/devices/{did}", headers=ADMIN)
    for rid in S["resellers"]:
        rv = MDB.lb_resellers.find_one({"_id": rid}) or {}
        for plan in ("annual", "two_years"):
            if rv.get(plan):
                requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": plan, "qty": -rv[plan]})
        requests.delete(f"{API}/resellers/{rid}", headers=ADMIN)
    for lid in S["layouts"]:
        requests.delete(f"{API}/layouts/{lid}", headers=ADMIN)
    for iid in S["items"]:
        requests.delete(f"{API}/items/{iid}", headers=ADMIN)
    w = requests.get(f"{API}/summary", headers=ADMIN).json()["wallet"]
    for plan in ("annual", "two_years"):
        diff = w0.get(plan, 0) - w.get(plan, 0)
        if diff:
            requests.post(f"{API}/credits", headers=ADMIN, json={"plan": plan, "qty": diff})


def wallet():
    return requests.get(f"{API}/summary", headers=ADMIN).json()["wallet"]


def pub(code):
    return requests.get(f"{API}/company_1/device/{code}")


class TestLauncherBox:
    def test_01_auth_required(self):
        assert requests.get(f"{API}/items").status_code == 401
        assert requests.get(f"{API}/items", headers=MEMBER).status_code == 200

    def test_02_upload_and_public_img(self):
        r = requests.post(f"{API}/files", headers=ADMIN, files={"file": ("zzt.png", png_bytes(), "image/png")})
        assert r.status_code == 200, r.text
        S["fid"] = r.json()["file_id"]
        g = requests.get(f"{API}/company_1/img/{S['fid']}")
        assert g.status_code == 200 and g.headers["content-type"].startswith("image/png")
        assert g.content[:4] == b"\x89PNG"
        assert requests.get(f"{API}/company_1/img/nope").status_code == 404
        bad = requests.post(f"{API}/files", headers=ADMIN, files={"file": ("x.txt", b"hi", "text/plain")})
        assert bad.status_code == 400

    def test_03_items_crud(self):
        for kind in ("app", "banner", "background"):
            r = requests.post(f"{API}/items", headers=ADMIN, json={"kind": kind, "name": f"ZZT {kind}", "file_id": S["fid"], "link": "com.zzt"})
            assert r.status_code == 200, r.text
            assert r.json()["kind"] == kind and "_id" not in r.json()
            S[kind] = r.json()["id"]
            S["items"].append(S[kind])
        u = requests.put(f"{API}/items/{S['app']}", headers=ADMIN, json={"kind": "app", "name": "ZZT app2", "file_id": S["fid"], "link": "com.zzt2"})
        assert u.status_code == 200
        got = {i["id"]: i for i in requests.get(f"{API}/items", headers=ADMIN).json()}
        assert got[S["app"]]["name"] == "ZZT app2" and got[S["app"]]["link"] == "com.zzt2"
        assert requests.post(f"{API}/items", headers=ADMIN, json={"kind": "xx", "name": "ZZT"}).status_code == 422
        assert requests.put(f"{API}/items/nope", headers=ADMIN, json={"kind": "app", "name": "ZZT"}).status_code == 404

    def test_04_layout_crud(self):
        body = {"name": "ZZT Layout", "logo_file_id": S["fid"], "background_id": S["background"], "banner_ids": [S["banner"]], "app_ids": [S["app"]], "message": "Oi"}
        r = requests.post(f"{API}/layouts", headers=ADMIN, json=body)
        assert r.status_code == 200
        S["layout"] = r.json()["id"]
        S["layouts"].append(S["layout"])
        assert requests.put(f"{API}/layouts/{S['layout']}", headers=ADMIN, json={**body, "name": "ZZT Layout2"}).status_code == 200
        lays = {l["id"]: l for l in requests.get(f"{API}/layouts", headers=ADMIN).json()}
        assert lays[S["layout"]]["name"] == "ZZT Layout2" and lays[S["layout"]]["app_ids"] == [S["app"]]
        assert requests.post(f"{API}/layouts", headers=ADMIN, json={"name": ""}).status_code == 422

    def test_05_device_create_normalize_duplicate(self):
        r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": "zzt-aa:bb cc 99", "name": "ZZT TV", "layout_id": S["layout"]})
        assert r.status_code == 200, r.text
        assert r.json()["code"] == "ZZTAABBCC99"
        S["dev"] = r.json()["id"]
        S["devices"].append(S["dev"])
        dup = requests.post(f"{API}/devices", headers=ADMIN, json={"code": "ZZT AA BB CC 99"})
        assert dup.status_code == 400
        assert pub("zzt-aabbcc99").json()["status"] == "inactive"
        u = pub("ZZTNOPE000")
        assert u.status_code == 200 and u.json()["status"] == "unknown"

    def test_06_credits_admin_only(self):
        assert requests.post(f"{API}/credits", headers=MEMBER, json={"plan": "annual", "qty": 1}).status_code == 403
        w = wallet()
        assert requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "annual", "qty": 3}).status_code == 200
        assert wallet()["annual"] == w["annual"] + 3
        neg = requests.post(f"{API}/credits", headers=ADMIN, json={"plan": "two_years", "qty": -(w["two_years"] + 1)})
        assert neg.status_code == 400

    def test_07_activate_and_public_active(self):
        w = wallet()
        r = requests.post(f"{API}/devices/{S['dev']}/activate", headers=ADMIN, json={"plan": "annual"})
        assert r.status_code == 200
        assert r.json()["expires_at"] == (TODAY + timedelta(days=365)).isoformat()
        assert wallet()["annual"] == w["annual"] - 1
        r2 = requests.post(f"{API}/devices/{S['dev']}/activate", headers=ADMIN, json={"plan": "annual"})
        assert r2.json()["expires_at"] == (TODAY + timedelta(days=730)).isoformat()
        p = pub("ZZTAABBCC99").json()
        assert p["status"] == "active"
        lay = p["layout"]
        assert lay["logo"].startswith("https://") and len(lay["banners"]) == 1 and len(lay["apps"]) == 1 and lay["background"]
        assert lay["apps"][0]["name"] == "ZZT app2"
        assert requests.get(lay["apps"][0]["image"]).status_code == 200

    def test_08_no_credits(self):
        w = wallet()
        if w["two_years"]:
            pytest.skip("wallet has two_years credits")
        r = requests.post(f"{API}/devices/{S['dev']}/activate", headers=ADMIN, json={"plan": "two_years"})
        assert r.status_code == 400 and "Sem créditos" in r.json()["detail"]

    def test_09_block_unblock(self):
        assert requests.post(f"{API}/devices/{S['dev']}/block", headers=ADMIN).status_code == 200
        assert pub("ZZTAABBCC99").json()["status"] == "blocked"
        devs = {d["id"]: d for d in requests.get(f"{API}/devices", headers=ADMIN).json()}
        assert devs[S["dev"]]["state"] == "blocked"
        assert requests.post(f"{API}/devices/{S['dev']}/unblock", headers=ADMIN).status_code == 200
        assert pub("ZZTAABBCC99").json()["status"] == "active"
        assert requests.post(f"{API}/devices/{S['dev']}/bogus", headers=ADMIN).status_code == 422

    def test_10_expired_by_gestao_client_and_keep_unlocked(self):
        body = {"code": "ZZTAABBCC99", "name": "ZZT TV", "layout_id": S["layout"], "gestao_client_id": REC_CLIENT}
        assert requests.put(f"{API}/devices/{S['dev']}", headers=ADMIN, json=body).status_code == 200
        assert pub("ZZTAABBCC99").json()["status"] == "active"
        MDB.gestao_receivables.update_one({"_id": REC_ID}, {"$set": {"due_date": (TODAY - timedelta(days=5)).isoformat()}})
        p = pub("ZZTAABBCC99").json()
        assert p["status"] == "expired" and "layout" not in p
        assert requests.post(f"{API}/devices/{S['dev']}/keep_unlocked", headers=ADMIN).status_code == 200
        assert pub("ZZTAABBCC99").json()["status"] == "active"
        assert requests.post(f"{API}/devices/{S['dev']}/unblock", headers=ADMIN).status_code == 200
        assert pub("ZZTAABBCC99").json()["status"] == "expired"

    def test_11_expired_by_date(self):
        r = requests.post(f"{API}/devices", headers=ADMIN, json={"code": "ZZT-EXP-01"})
        S["dev2"] = r.json()["id"]
        S["devices"].append(S["dev2"])
        MDB.lb_devices.update_one({"_id": S["dev2"]}, {"$set": {"expires_at": (TODAY - timedelta(days=1)).isoformat()}})
        assert pub("ZZTEXP01").json()["status"] == "expired"
        # UI shows "Liberar mesmo vencido" for any expired device; check whether it frees a date-expired one
        requests.post(f"{API}/devices/{S['dev2']}/keep_unlocked", headers=ADMIN)
        S["keep_unlocked_date_expired"] = pub("ZZTEXP01").json()["status"]
        print("keep_unlocked on date-expired ->", S["keep_unlocked_date_expired"])

    def test_12_resellers_flow(self):
        r = requests.post(f"{API}/resellers", headers=ADMIN, json={"name": "ZZT Revenda"})
        assert r.status_code == 200
        rid = r.json()["id"]
        S["resellers"].append(rid)
        w = wallet()
        assert requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": 1}).status_code == 200
        assert wallet()["annual"] == w["annual"] - 1
        rv = {x["id"]: x for x in requests.get(f"{API}/resellers", headers=ADMIN).json()}[rid]
        assert rv["annual"] == 1
        big = requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": 9999 if False else 1000})
        assert big.status_code == 400
        assert requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": -5}).status_code == 400
        assert requests.delete(f"{API}/resellers/{rid}", headers=ADMIN).status_code == 400
        # device linked to reseller consumes reseller credit
        d = requests.post(f"{API}/devices", headers=ADMIN, json={"code": "ZZTRESEL01", "reseller_id": rid}).json()
        S["devices"].append(d["id"])
        w = wallet()
        assert requests.post(f"{API}/devices/{d['id']}/activate", headers=ADMIN, json={"plan": "annual"}).status_code == 200
        assert wallet()["annual"] == w["annual"]
        rv = {x["id"]: x for x in requests.get(f"{API}/resellers", headers=ADMIN).json()}[rid]
        assert rv["annual"] == 0 and rv["devices"] == 1
        no = requests.post(f"{API}/devices/{d['id']}/activate", headers=ADMIN, json={"plan": "annual"})
        assert no.status_code == 400 and "Sem créditos" in no.json()["detail"]
        # send then take back, then delete ok
        requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": 1})
        assert requests.post(f"{API}/resellers/{rid}/credits", headers=ADMIN, json={"plan": "annual", "qty": -1}).status_code == 200
        assert requests.delete(f"{API}/resellers/{rid}", headers=ADMIN).status_code == 200
        S["resellers"].remove(rid)
        assert MDB.lb_devices.find_one({"_id": d["id"]})["reseller_id"] is None

    def test_13_logs(self):
        allr = requests.get(f"{API}/logs", headers=ADMIN).json()
        sent = requests.get(f"{API}/logs", params={"kind": "sent"}, headers=ADMIN).json()
        rech = requests.get(f"{API}/logs", params={"kind": "recharges"}, headers=ADMIN).json()
        assert len(allr) >= len(sent) + len(rech)
        assert sent and all(x["action"] in ("Créditos enviados", "Créditos recolhidos") for x in sent)
        assert rech and all(x["action"] == "Recarga" for x in rech)
        assert any("ZZTAABBCC99" in x["detail"] for x in allr)

    def test_14_summary(self):
        s = requests.get(f"{API}/summary", headers=ADMIN).json()
        devs = requests.get(f"{API}/devices", headers=ADMIN).json()
        assert s["devices"] == len(devs)
        assert s["active"] == sum(1 for d in devs if d["state"] == "active")
        assert s["blocked"] == sum(1 for d in devs if d["state"] == "blocked")
        assert s["company_id"] == "company_1"

    def test_15_delete_item_pulls_from_layout(self):
        assert requests.delete(f"{API}/items/{S['banner']}", headers=ADMIN).status_code == 200
        S["items"].remove(S["banner"])
        lay = {l["id"]: l for l in requests.get(f"{API}/layouts", headers=ADMIN).json()}[S["layout"]]
        assert S["banner"] not in lay["banner_ids"]
        assert requests.delete(f"{API}/layouts/{S['layout']}", headers=ADMIN).status_code == 200
        S["layouts"].remove(S["layout"])
        assert MDB.lb_devices.find_one({"_id": S["dev"]})["layout_id"] is None
