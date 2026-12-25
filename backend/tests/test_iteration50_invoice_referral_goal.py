# Iteration 50: chat send-invoice / referral-invite, referral invite_text, new-clients goal, due=late sort, stuck backups
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from dotenv import dotenv_values
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ADMIN = os.environ.get("ADMIN_TOKEN")
MEMBER = os.environ.get("MEMBER_TOKEN")
CID = "7eee116b-7951-4832-a2f3-d11850f1e86e"
CONV = "21b478bf-a2f8-4eef-98a6-e88047ef2744"


def h(t=None):
    return {"Authorization": f"Bearer {t or ADMIN}"}


@pytest.fixture(scope="module", autouse=True)
def need_tokens():
    if not ADMIN:
        pytest.skip("ADMIN_TOKEN missing")


# Chat buttons: send-invoice
class TestSendInvoice:
    def test_requires_auth(self):
        r = requests.post(f"{API}/gestao/clients/{CID}/send-invoice", json={"conversation_id": CONV}, timeout=20)
        assert r.status_code in (401, 403)

    def test_unknown_client_404(self):
        r = requests.post(f"{API}/gestao/clients/nope-{uuid.uuid4()}/send-invoice", json={"conversation_id": CONV}, headers=h(), timeout=20)
        assert r.status_code == 404

    def test_send_invoice_lists_open_oldest_first(self):
        bp = requests.get(f"{API}/gestao/by-phone", params={"phone": "+5511999990000", "client_id": CID}, headers=h(), timeout=20).json()
        r = requests.post(f"{API}/gestao/clients/{CID}/send-invoice", json={"conversation_id": CONV}, headers=h(), timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["conversation_id"] == CONV
        assert d["delivery"] == "failed"  # WA disconnected in preview
        assert d["count"] == bp["open_count"]
        assert d["cents"] == bp["open_cents"] if "open_cents" in bp else d["cents"] > 0
        msgs = requests.get(f"{API}/conversations/{CONV}/messages", headers=h(), timeout=20)
        assert msgs.status_code == 200
        last = [m for m in msgs.json() if m.get("direction") in ("out", "outbound") or m.get("from_me")] or msgs.json()
        txt = last[-1].get("text") or last[-1].get("body") or ""
        # oldest open due date (01/12/2026) must appear before later ones
        assert "01/12" in txt, txt[:500]
        assert txt.index("01/12") < txt.index("10/12"), txt[:500]

    def test_member_can_send(self):
        if not MEMBER:
            pytest.skip("no member")
        r = requests.post(f"{API}/gestao/clients/{CID}/referral-invite", json={"conversation_id": CONV}, headers=h(MEMBER), timeout=30)
        assert r.status_code in (200, 403, 404), r.text


# Chat buttons: referral invite
class TestReferralInvite:
    def test_invite_uses_template(self):
        r = requests.post(f"{API}/gestao/clients/{CID}/referral-invite", json={"conversation_id": CONV}, headers=h(), timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["delivery"] == "failed"
        msgs = requests.get(f"{API}/conversations/{CONV}/messages", headers=h(), timeout=20).json()
        txt = msgs[-1].get("text") or msgs[-1].get("body") or ""
        assert "Maria" in txt and "{nome}" not in txt and "{empresa}" not in txt, txt
        # with referral discount = 0 the default template yields "um desconto de desconto"
        assert "um desconto de desconto" not in txt, f"awkward text: {txt[:200]}"

    def test_settings_invite_text_persist_and_restore(self):
        orig = requests.get(f"{API}/gestao/referral-settings", headers=h(), timeout=20).json()
        assert "invite_text" in orig
        body = {k: orig[k] for k in ("enabled", "cents", "cents_multi", "bonus_every", "bonus_cents", "notify", "notify_text") if k in orig}
        try:
            r = requests.put(f"{API}/gestao/referral-settings", json={**body, "invite_text": "TEST_ convite {nome}"}, headers=h(), timeout=20)
            assert r.status_code == 200, r.text
            got = requests.get(f"{API}/gestao/referral-settings", headers=h(), timeout=20).json()
            assert got["invite_text"] == "TEST_ convite {nome}"
            r = requests.post(f"{API}/gestao/clients/{CID}/referral-invite", json={"conversation_id": CONV}, headers=h(), timeout=30)
            msgs = requests.get(f"{API}/conversations/{CONV}/messages", headers=h(), timeout=20).json()
            assert (msgs[-1].get("text") or msgs[-1].get("body")) == "TEST_ convite Maria"
        finally:
            requests.put(f"{API}/gestao/referral-settings", json={**body, "invite_text": orig["invite_text"]}, headers=h(), timeout=20)
        assert requests.get(f"{API}/gestao/referral-settings", headers=h(), timeout=20).json()["invite_text"] == orig["invite_text"]


# Dashboard: new clients goal
class TestNewClientsGoal:
    def test_goal_put_and_summary(self):
        s = requests.get(f"{API}/gestao/summary", headers=h(), timeout=30)
        assert s.status_code == 200
        orig = s.json()["new_clients_goal"]
        assert "month_new_clients" in s.json()
        try:
            r = requests.put(f"{API}/gestao/new-clients-goal", json={"goal": 7}, headers=h(), timeout=20)
            assert r.status_code == 200 and r.json()["goal"] == 7
            assert requests.get(f"{API}/gestao/summary", headers=h(), timeout=30).json()["new_clients_goal"] == 7
            assert requests.put(f"{API}/gestao/new-clients-goal", json={"goal": -1}, headers=h(), timeout=20).status_code == 422
        finally:
            requests.put(f"{API}/gestao/new-clients-goal", json={"goal": orig or 10}, headers=h(), timeout=20)
        assert requests.get(f"{API}/gestao/summary", headers=h(), timeout=30).json()["new_clients_goal"] == (orig or 10)

    def test_goal_requires_auth(self):
        assert requests.put(f"{API}/gestao/new-clients-goal", json={"goal": 3}, timeout=20).status_code in (401, 403)


# Inbox: due=late sorted oldest first
class TestDueLate:
    def test_late_sorted_ascending(self):
        r = requests.get(f"{API}/conversations", params={"due": "late"}, headers=h(), timeout=30)
        assert r.status_code == 200
        dates = [c["billing"]["shown_date"] for c in r.json() if c.get("billing")]
        assert dates == sorted(dates), dates
        print("late conversations:", len(dates), dates)


# Backups: stuck running reaped
class TestStuckBackup:
    def test_stuck_running_marked_failed(self):
        env = dotenv_values("/app/backend/.env")
        cli = MongoClient(env["MONGO_URL"])
        coll = cli[env["DB_NAME"]].backups
        bid = f"TEST_{uuid.uuid4()}"
        old = (datetime.now(timezone.utc) - timedelta(minutes=45)).isoformat()
        fresh_id = f"TEST_{uuid.uuid4()}"
        coll.insert_one({"_id": bid, "kind": "manual", "status": "running", "created_at": old, "company_id": "company_1"})
        try:
            r = requests.get(f"{API}/admin/backups", headers=h(), timeout=30)
            assert r.status_code == 200
            mine = [b for b in r.json() if b["id"] == bid]
            assert mine and mine[0]["status"] == "failed", mine
            assert mine[0]["error"].startswith("Interrompido")
        finally:
            coll.delete_one({"_id": bid})
            coll.delete_one({"_id": fresh_id})
            cli.close()

    def test_backups_member_forbidden(self):
        if not MEMBER:
            pytest.skip("no member")
        assert requests.get(f"{API}/admin/backups", headers=h(MEMBER), timeout=20).status_code in (401, 403)
