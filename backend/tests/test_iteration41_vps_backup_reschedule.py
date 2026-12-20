# Iteration 41: VPS codes (full edition toggle, restart/reinstall commands), backup options/restore jobs/50GB upload,
# app catalog last_parts, chat reschedule combine/undo + mute back, Gestão 'combined' filter, platform-mp
import os, re, io, gzip, json, time, datetime
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
API = f"{BASE_URL}/api"
TOKS = re.findall(r"TOKEN=(\S+)", open("/tmp/creds.txt").read())
H = {"Authorization": f"Bearer {TOKS[0]}"}
HM = {"Authorization": f"Bearer {TOKS[1]}"}
_env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if l.split("=")[0] in ("MONGO_URL", "DB_NAME"))
DB = MongoClient(_env["MONGO_URL"].strip('"'))[_env["DB_NAME"].strip('"')]
TODAY = datetime.date.today()


def _add_month(d):
    y, m = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
    return datetime.date(y, m, min(d.day, 28))


# ---------- Releases: install codes ----------
@pytest.fixture(scope="module")
def code():
    r = requests.post(f"{API}/releases/admin/codes", headers=H, json={"name": "TEST_iter41 VPS", "phone": ""})
    assert r.status_code == 200, r.text
    c = r.json()
    yield c
    DB.install_codes.delete_one({"_id": c["id"]})
    DB.installs.delete_many({"_id": "TEST_iter41_install"})


class TestReleases:
    def test_full_toggle_persists(self, code):
        assert code["full"] is False
        r = requests.patch(f"{API}/releases/admin/codes/{code['id']}", headers=H, json={"full": True})
        assert r.status_code == 200
        c = next(x for x in requests.get(f"{API}/releases/admin", headers=H).json()["codes"] if x["id"] == code["id"])
        assert c["full"] is True

    def test_heartbeat_returns_full(self, code):
        r = requests.post(f"{API}/releases/heartbeat", headers={"Authorization": f"Bearer {code['code']}"},
                          json={"install_id": "TEST_iter41_install", "domain": "test-iter41.example.com", "version": "x"})
        assert r.status_code == 200, r.text
        assert r.json()["full"] is True
        requests.patch(f"{API}/releases/admin/codes/{code['id']}", headers=H, json={"full": False})
        r = requests.post(f"{API}/releases/heartbeat", headers={"Authorization": f"Bearer {code['code']}"},
                          json={"install_id": "TEST_iter41_install", "domain": "test-iter41.example.com"})
        assert r.json()["full"] is False

    def test_invalid_action_422(self, code):
        r = requests.post(f"{API}/releases/admin/codes/{code['id']}/action", headers=H, json={"action": "format"})
        assert r.status_code == 422

    def test_action_unknown_code_404(self):
        r = requests.post(f"{API}/releases/admin/codes/nope-iter41/action", headers=H, json={"action": "restart"})
        assert r.status_code == 404

    def test_action_member_forbidden(self, code):
        r = requests.post(f"{API}/releases/admin/codes/{code['id']}/action", headers=HM, json={"action": "restart"})
        assert r.status_code in (401, 403)

    @pytest.mark.parametrize("action,ok", [("restart", True), ("reinstall", False)])
    def test_command_flow(self, code, action, ok):
        r = requests.post(f"{API}/releases/admin/codes/{code['id']}/action", headers=H, json={"action": action})
        assert r.status_code == 200, r.text
        cmd = r.json(); assert cmd["status"] == "pending" and cmd["action"] == action
        vh = {"Authorization": f"Bearer {code['code']}"}
        first = requests.get(f"{API}/releases/command", headers=vh).json()
        assert first == {"action": action, "id": cmd["id"]}
        assert requests.get(f"{API}/releases/command", headers=vh).json() == {}
        c = next(x for x in requests.get(f"{API}/releases/admin", headers=H).json()["codes"] if x["id"] == code["id"])
        assert c["command"]["status"] == "applying"
        r = requests.post(f"{API}/releases/command-result", headers=vh, json={"action": action, "id": cmd["id"], "ok": ok, "detail": "TEST detail"})
        assert r.status_code == 200
        c = next(x for x in requests.get(f"{API}/releases/admin", headers=H).json()["codes"] if x["id"] == code["id"])
        assert c["command"]["status"] == ("done" if ok else "failed")
        assert c["command"]["detail"] == "TEST detail"

    def test_command_no_token_401(self):
        assert requests.get(f"{API}/releases/command").status_code == 401


# ---------- Backups ----------
def _wait(url, key="status", timeout=600):
    end = time.time() + timeout
    while time.time() < end:
        d = requests.get(url, headers=H).json()
        if (d.get(key) if isinstance(d, dict) else None) in ("done", "failed"):
            return d
        time.sleep(3)
    raise AssertionError(f"timeout {url}")


class TestBackups:
    def test_settings_persist_and_restore(self):
        orig = requests.get(f"{API}/admin/backups/settings", headers=H).json()
        assert "drive_available" in orig and "include_av" in orig and "alert_phone" in orig
        r = requests.put(f"{API}/admin/backups/settings", headers=H, json={"include_av": True, "drive": False, "alert_phone": "+55 (11) 0000-0000"})
        assert r.status_code == 200
        assert r.json()["alert_phone"] == "551100000000"
        g = requests.get(f"{API}/admin/backups/settings", headers=H).json()
        assert g["include_av"] is True and g["alert_phone"] == "551100000000"
        requests.put(f"{API}/admin/backups/settings", headers=H, json={"include_av": orig["include_av"], "drive": orig["drive"], "alert_phone": orig["alert_phone"]})
        g = requests.get(f"{API}/admin/backups/settings", headers=H).json()
        assert g["include_av"] == orig["include_av"] and g["alert_phone"] == orig["alert_phone"]

    def test_member_cannot_read_settings(self):
        assert requests.get(f"{API}/admin/backups/settings", headers=HM).status_code in (401, 403)

    def test_upload_limits(self):
        big = 10 * 1024 ** 3
        r = requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST.jsonl.gz", "size": big, "purpose": "backup"})
        assert r.status_code == 200, r.text
        DB.uploads.delete_one({"_id": r.json()["upload_id"]})
        assert requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST.bin", "size": big}).status_code == 413
        assert requests.post(f"{API}/uploads", headers=HM, json={"filename": "TEST.bin", "size": big, "purpose": "backup"}).status_code == 413
        assert requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST.bin", "size": 51 * 1024 ** 3, "purpose": "backup"}).status_code == 413

    def test_backup_now_restore_saved_and_upload(self):
        r = requests.post(f"{API}/admin/backups", headers=H)
        if r.status_code == 409:
            pytest.skip("backup already running")
        assert r.status_code == 200, r.text
        bid = r.json()["id"]
        end = time.time() + 600
        while time.time() < end:
            b = next((x for x in requests.get(f"{API}/admin/backups", headers=H).json() if x["id"] == bid), {})
            if b.get("status") in ("done", "failed"):
                break
            time.sleep(4)
        assert b.get("status") == "done", b
        for k in ("gestao_clients", "photos", "pdfs", "apks"):
            assert k in b["counts"], b["counts"]
        # restore the saved backup (nothing new is added: it never overwrites)
        r = requests.post(f"{API}/admin/backups/{bid}/restore", headers=H)
        assert r.status_code == 200 and "restore_id" in r.json(), r.text
        st = _wait(f"{API}/admin/backups/restores/{r.json()['restore_id']}")
        assert st["status"] == "done", st
        assert "conversations" in st["added"] and "photos" in st["added"]

    def test_restore_upload_small_real_backup(self):
        # small real backup: header + first records of the latest downloaded backup
        bid = next(x["id"] for x in requests.get(f"{API}/admin/backups", headers=H).json() if x["status"] == "done")
        resp = requests.get(f"{API}/admin/backups/{bid}/download", headers=H, stream=True)
        assert resp.status_code == 200
        gz = gzip.GzipFile(fileobj=resp.raw)
        lines = [gz.readline() for _ in range(40)]
        resp.close()
        data = gzip.compress(b"".join(l for l in lines if l))
        up = requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST_backup.jsonl.gz", "size": len(data), "purpose": "backup",
                                                               "content_type": "application/gzip"}).json()
        cs = up["chunk_size"]
        for i in range(0, len(data), cs):
            rr = requests.put(f"{API}/uploads/{up['upload_id']}/chunks/{i // cs}", headers=H, data=data[i:i + cs])
            assert rr.status_code == 200, rr.text
        r = requests.post(f"{API}/admin/backups/restore-upload", headers=H, data={"upload_id": up["upload_id"]})
        assert r.status_code == 200 and "restore_id" in r.json(), r.text
        st = _wait(f"{API}/admin/backups/restores/{r.json()['restore_id']}")
        assert st["status"] == "done", st

    def test_restore_upload_non_backup_purpose_404(self):
        up = requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST.bin", "size": 10}).json()
        requests.put(f"{API}/uploads/{up['upload_id']}/chunks/0", headers=H, data=b"0123456789")
        r = requests.post(f"{API}/admin/backups/restore-upload", headers=H, data={"upload_id": up["upload_id"]})
        assert r.status_code == 404
        DB.upload_chunks.delete_many({"upload_id": up["upload_id"]}); DB.uploads.delete_one({"_id": up["upload_id"]})

    def test_restore_upload_invalid_file_fails(self):
        data = b"not a backup at all\n"
        up = requests.post(f"{API}/uploads", headers=H, json={"filename": "TEST.gz", "size": len(data), "purpose": "backup"}).json()
        requests.put(f"{API}/uploads/{up['upload_id']}/chunks/0", headers=H, data=data)
        r = requests.post(f"{API}/admin/backups/restore-upload", headers=H, data={"upload_id": up["upload_id"]})
        assert r.status_code == 200
        st = _wait(f"{API}/admin/backups/restores/{r.json()['restore_id']}")
        assert st["status"] == "failed" and "backup" in st.get("error", "").lower(), st


# ---------- Platform MP ----------
def test_platform_mp():
    r = requests.get(f"{API}/admin/companies/platform-mp", headers=H)
    assert r.status_code == 200
    d = r.json(); assert isinstance(d["from_env"], bool) and "account" in d
    assert "token" not in d


# ---------- App catalog last_parts + reschedule/combined ----------
@pytest.fixture(scope="module")
def client_conv():
    ph = "5511987650411"
    g = requests.post(f"{API}/gestao/clients", headers=H, json={"name": "TEST_iter41 Resched", "phone": ph,
                      "plan": {"plan": "Mensal", "value_cents": 1500, "due_date": TODAY.isoformat(), "billing": True}, "info": {}})
    assert g.status_code == 200, g.text
    conv = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST oi", "customer_name": "TEST_iter41 Resched", "customer_phone": "+" + ph}).json()
    out = {"gid": g.json()["id"], "conv": conv["conversation_id"]}
    yield out
    requests.delete(f"{API}/gestao/clients/{out['gid']}", headers=H)
    DB.conversations.delete_one({"_id": out["conv"]}); DB.messages.delete_many({"conversation_id": out["conv"]})


def test_app_catalog_last_parts(client_conv):
    a = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_iter41 App", "downloader": "111", "ntdown": "222", "link": "https://example.com/a"})
    assert a.status_code == 200, a.text
    aid = a.json()["id"]
    try:
        r = requests.post(f"{API}/conversations/{client_conv['conv']}/send-app/{aid}", headers=H, json={"apk": True, "downloader": True, "ntdown": False, "link": True})
        assert r.status_code == 200, r.text
        assert "222" not in (r.json().get("text") or r.json().get("caption") or "")
        app = next(x for x in requests.get(f"{API}/app-catalog", headers=H).json() if x["id"] == aid)
        assert app["last_parts"]["ntdown"] is False and app["last_parts"]["downloader"] is True
    finally:
        requests.delete(f"{API}/app-catalog/{aid}", headers=H)


class TestReschedule:
    def _g(self, gid):
        return DB.gestao_clients.find_one({"_id": gid})

    def test_combine_uncombine_and_filter(self, client_conv):
        gid, cid = client_conv["gid"], client_conv["conv"]
        nxt = self._g(gid)["plan"]
        r = requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=H, json={"date": _add_month(TODAY).isoformat()})
        assert r.status_code == 200, r.text
        comb = r.json()["combined"]
        assert comb and comb["from"] == TODAY.isoformat() and comb["amount_cents"] == 3000, r.json()
        g = self._g(gid)
        assert g["plan"]["due_date"] == comb["to"] and len(g["plan"]["combined_stack"]) == 1
        assert g["info"]["no_messages_until"] == g["info"]["mute_by_reschedule"]
        # filter + counts
        lst = requests.get(f"{API}/gestao/clients", headers=H, params={"due": "combined"}).json()
        items = lst if isinstance(lst, list) else lst.get("items") or lst.get("clients") or []
        assert any(x.get("id") == gid for x in items), str(lst)[:300]
        counts = requests.get(f"{API}/gestao/due-counts", headers=H).json()
        assert counts.get("combined", 0) >= 1
        # undo
        r = requests.post(f"{API}/conversations/{cid}/billing/uncombine", headers=H)
        assert r.status_code == 200, r.text
        g = self._g(gid)
        assert g["plan"]["due_date"] == TODAY.isoformat() and not g["plan"].get("combined_stack")
        assert not g["info"].get("no_messages_until"), g["info"]
        rec = DB.gestao_receivables.find_one({"plan_client_id": gid, "status": "open"})
        assert rec["due_date"] == TODAY.isoformat() and rec["amount_cents"] == 1500 and not rec.get("carried_cents"), rec
        assert requests.post(f"{API}/conversations/{cid}/billing/uncombine", headers=H).status_code == 400
        lst = requests.get(f"{API}/gestao/clients", headers=H, params={"due": "combined"}).json()
        items = lst if isinstance(lst, list) else lst.get("items") or lst.get("clients") or []
        assert not any(x.get("id") == gid for x in items)

    def test_mute_moves_back(self, client_conv):
        gid, cid = client_conv["gid"], client_conv["conv"]
        d10, d5 = TODAY + datetime.timedelta(days=10), TODAY + datetime.timedelta(days=5)
        assert requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=H, json={"date": d10.isoformat()}).status_code == 200
        assert self._g(gid)["info"]["no_messages_until"] == (d10 - datetime.timedelta(days=1)).isoformat()
        assert requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=H, json={"date": d5.isoformat()}).status_code == 200
        assert self._g(gid)["info"]["no_messages_until"] == (d5 - datetime.timedelta(days=1)).isoformat()

    def test_manual_mute_not_moved_back(self, client_conv):
        gid, cid = client_conv["gid"], client_conv["conv"]
        far = (TODAY + datetime.timedelta(days=20)).isoformat()
        DB.gestao_clients.update_one({"_id": gid}, {"$set": {"info.no_messages_until": far}})  # as if set by hand in the ficha
        assert requests.post(f"{API}/conversations/{cid}/billing/reschedule", headers=H, json={"date": (TODAY + datetime.timedelta(days=3)).isoformat()}).status_code == 200
        assert self._g(gid)["info"]["no_messages_until"] == far
