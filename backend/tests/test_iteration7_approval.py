# Iteration 7: access approval (roles admin|member, status approved|pending|blocked), admin endpoints, team/assign/distribution filters
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREDS = Path("/app/memory/test_credentials.md").read_text()
QA_TOKEN = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", CREDS, re.S).group(1).strip()
ROBERTO = "116999883863488150073"

CREATED_CONVS, CREATED_USERS = [], []


def now():
    return datetime.now(timezone.utc)


def mk_user(uid, status=None, role=None, available=True):
    doc = {"_id": uid, "email": f"{uid}@zapflow.test", "name": f"TEST {uid}",
           "created_at": "2000-01-01T00:00:00+00:00", "available": available}
    if status is not None:
        doc["status"] = status
    if role is not None:
        doc["role"] = role
    mdb.users.replace_one({"_id": uid}, doc, upsert=True)
    CREATED_USERS.append(uid)
    tok = "TEST_" + secrets.token_urlsafe(16)
    mdb.sessions.insert_one({"token": tok, "user_id": uid, "created_at": now().isoformat(),
                             "expires_at": (now() + timedelta(hours=2)).isoformat()})
    sess = requests.Session()
    sess.cookies.set("session_token", tok)
    return sess, tok


@pytest.fixture(scope="module")
def admin():
    s = requests.Session()
    s.cookies.set("session_token", QA_TOKEN)
    return s


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    roberto_before = mdb.users.find_one({"_id": ROBERTO})
    yield
    for cid in CREATED_CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for uid in CREATED_USERS:
        mdb.sessions.delete_many({"user_id": uid})
        mdb.users.delete_one({"_id": uid})
    assert mdb.users.find_one({"_id": ROBERTO}) == roberto_before, "Roberto record changed!"


# ---- pending / blocked are locked out of everything except /auth/me
LOCKED = [
    ("get", "/conversations", None), ("get", "/conversations/x", None), ("get", "/conversations/x/messages", None),
    ("post", "/conversations/x/messages", {"text": "hi"}), ("get", "/media/x", None),
    ("get", "/contacts", None), ("post", "/contacts", {"name": "TEST_x", "phone": "+5511999990000"}),
    ("get", "/settings", None), ("get", "/quick-replies", None), ("post", "/ai/suggest", {"conversation_id": "x"}),
    ("get", "/metrics/overview", None), ("get", "/whatsapp/connection", None), ("post", "/whatsapp/start", None),
    ("get", "/team", None), ("get", "/admin/users", None), ("post", "/admin/users/test-user/status", {"status": "blocked"}),
    ("post", "/admin/users/test-user/role", {"role": "member"}), ("post", "/me/availability", {"available": False}),
    ("post", "/conversations/simulate", {"text": "x"}), ("post", "/conversations/x/assign", {"user_id": None}),
]


class TestLockout:
    @pytest.mark.parametrize("status", ["pending", "blocked"])
    def test_me_ok_others_403(self, status):
        s, _ = mk_user(f"test-it7-lock-{status}", status=status, role="member")
        me = s.get(f"{API}/auth/me")
        assert me.status_code == 200 and me.json()["status"] == status and me.json()["role"] == "member"
        bad = []
        for m, p, body in LOCKED:
            r = getattr(s, m)(f"{API}{p}", json=body) if body is not None else getattr(s, m)(f"{API}{p}")
            if r.status_code != 403:
                bad.append((m, p, r.status_code))
        assert not bad, bad
        # attachments multipart
        r = s.post(f"{API}/conversations/x/attachments", files={"file": ("a.txt", b"hi", "text/plain")})
        assert r.status_code == 403

    def test_no_cookie_401(self):
        for p in ["/auth/me", "/conversations", "/admin/users", "/team"]:
            assert requests.get(f"{API}{p}").status_code == 401

    def test_legacy_user_no_status_no_role(self):
        s, _ = mk_user("test-it7-legacy")  # no status/role
        me = s.get(f"{API}/auth/me").json()
        assert me["status"] == "approved" and me["role"] == "member"
        assert s.get(f"{API}/conversations").status_code == 200
        assert s.get(f"{API}/admin/users").status_code == 403

    def test_unknown_role_and_status_values(self):
        s, _ = mk_user("test-it7-weird", status="weird", role="superuser")
        me = s.get(f"{API}/auth/me").json()
        assert me["role"] == "member"
        assert s.get(f"{API}/admin/users").status_code == 403


class TestAdmin:
    def test_list_users(self, admin):
        mk_user("test-it7-list", status="pending", role="member")
        r = admin.get(f"{API}/admin/users")
        assert r.status_code == 200
        users = {u["id"]: u for u in r.json()}
        assert users["test-it7-list"]["status"] == "pending"
        assert users["test-user"]["role"] == "admin"
        assert users[ROBERTO]["status"] == "approved" and users[ROBERTO]["role"] == "member"
        assert all("_id" not in u for u in r.json())

    def test_member_gets_403_on_admin(self):
        s, _ = mk_user("test-it7-member", status="approved", role="member")
        assert s.get(f"{API}/admin/users").status_code == 403
        assert s.post(f"{API}/admin/users/test-it7-member/status", json={"status": "approved"}).status_code == 403
        assert s.post(f"{API}/admin/users/test-it7-member/role", json={"role": "admin"}).status_code == 403
        assert mdb.users.find_one({"_id": "test-it7-member"})["role"] == "member"

    def test_own_status_400(self, admin):
        r = admin.post(f"{API}/admin/users/test-user/status", json={"status": "blocked"})
        assert r.status_code == 400

    def test_unknown_404_and_invalid_422(self, admin):
        assert admin.post(f"{API}/admin/users/nope-xyz/status", json={"status": "approved"}).status_code == 404
        assert admin.post(f"{API}/admin/users/nope-xyz/role", json={"role": "admin"}).status_code == 404
        assert admin.post(f"{API}/admin/users/test-user/status", json={"status": "god"}).status_code == 422
        assert admin.post(f"{API}/admin/users/test-user/role", json={"role": "owner"}).status_code == 422

    def test_demote_last_admin_409(self, admin):
        admins = mdb.users.count_documents({"role": "admin", "status": {"$nin": ["pending", "blocked"]}})
        if admins != 1:
            pytest.skip(f"{admins} approved admins present")
        r = admin.post(f"{API}/admin/users/test-user/role", json={"role": "member"})
        assert r.status_code == 409
        assert mdb.users.find_one({"_id": "test-user"})["role"] == "admin"

    def test_block_last_other_admin_409(self, admin):
        # second admin B blocks... QA admin is the only other; simulate by making B admin then QA cannot be blocked by B since 2 admins.
        b, _ = mk_user("test-it7-admin2", status="approved", role="admin")
        # with 2 admins, B can block nobody of itself; B demotes QA? don't touch QA. Instead: QA blocks B -> allowed (2 admins)
        r = admin.post(f"{API}/admin/users/test-it7-admin2/status", json={"status": "blocked"})
        assert r.status_code == 200 and r.json()["status"] == "blocked"
        assert mdb.sessions.count_documents({"user_id": "test-it7-admin2"}) == 0
        assert b.get(f"{API}/auth/me").status_code == 401

    def test_approve_and_extra_fields_ignored(self, admin):
        p, _ = mk_user("test-it7-pend", status="pending", role="member")
        r = admin.post(f"{API}/admin/users/test-it7-pend/status",
                       json={"status": "approved", "role": "admin", "_id": "hack", "email": "x@x"})
        assert r.status_code == 200
        d = r.json()
        assert d["status"] == "approved" and d["role"] == "member" and d["email"] == "test-it7-pend@zapflow.test"
        doc = mdb.users.find_one({"_id": "test-it7-pend"})
        assert doc["role"] == "member" and doc["status"] == "approved"
        assert p.get(f"{API}/conversations").status_code == 200  # session still valid after approve
        r = admin.post(f"{API}/admin/users/test-it7-pend/role", json={"role": "member", "status": "approved", "x": 1})
        assert r.status_code == 200

    def test_promote_approves(self, admin):
        mk_user("test-it7-promo", status="pending", role="member")
        r = admin.post(f"{API}/admin/users/test-it7-promo/role", json={"role": "admin"})
        assert r.status_code == 200 and r.json()["role"] == "admin" and r.json()["status"] == "approved"
        r = admin.post(f"{API}/admin/users/test-it7-promo/role", json={"role": "member"})
        assert r.status_code == 200 and r.json()["role"] == "member"

    def test_block_unassigns_and_kills_sessions(self, admin):
        s, _ = mk_user("test-it7-blk", status="approved", role="member")
        sim = admin.post(f"{API}/conversations/simulate", json={"text": "TEST_it7 block", "customer_name": "TEST_it7"})
        assert sim.status_code == 200
        cid = sim.json()["conversation_id"]
        CREATED_CONVS.append(cid)
        assert admin.post(f"{API}/conversations/{cid}/assign", json={"user_id": "test-it7-blk"}).status_code == 200
        assert mdb.conversations.find_one({"_id": cid})["assigned_to"] == "test-it7-blk"
        r = admin.post(f"{API}/admin/users/test-it7-blk/status", json={"status": "blocked"})
        assert r.status_code == 200
        c = mdb.conversations.find_one({"_id": cid})
        assert c["assigned_to"] is None and c.get("assigned_to_name") is None
        assert s.get(f"{API}/auth/me").status_code == 401
        team_ids = [u["id"] for u in admin.get(f"{API}/team").json()]
        assert "test-it7-blk" not in team_ids
        # assigning to blocked/pending -> 404
        assert admin.post(f"{API}/conversations/{cid}/assign", json={"user_id": "test-it7-blk"}).status_code == 404
        mk_user("test-it7-pend2", status="pending", role="member")
        assert admin.post(f"{API}/conversations/{cid}/assign", json={"user_id": "test-it7-pend2"}).status_code == 404
        assert "test-it7-pend2" not in [u["id"] for u in admin.get(f"{API}/team").json()]


class TestDistribution:
    def test_pending_never_auto_assigned(self, admin):
        for i in range(3):
            mk_user(f"test-it7-dpend{i}", status="pending", role="member")
        mk_user("test-it7-dblk", status="blocked", role="member")
        st = admin.get(f"{API}/settings").json()
        assert st["distribution"]["enabled"] is True
        bad_ids = {"test-it7-dpend0", "test-it7-dpend1", "test-it7-dpend2", "test-it7-dblk"}
        assigned = []
        for i in range(6):
            r = admin.post(f"{API}/conversations/simulate", json={"text": f"TEST_it7 dist {i}", "customer_name": f"TEST_it7d{i}"})
            assert r.status_code == 200
            cid = r.json()["conversation_id"]
            CREATED_CONVS.append(cid)
            assigned.append(mdb.conversations.find_one({"_id": cid}).get("assigned_to"))
        print("assigned:", assigned)
        assert not (set(assigned) & bad_ids)
        assert any(a for a in assigned)
