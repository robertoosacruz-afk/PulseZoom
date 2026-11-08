# Iteration 8: admin pre-registration of attendants (invites), edit/delete, team/assign/distribution/last-admin filters, first-login merge
import asyncio
import os
import re
import secrets
import sys
import types
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient


def fake_token(tag: str) -> str:
    return f"fake-session-not-a-secret-{tag}"


load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREDS = Path("/app/memory/test_credentials.md").read_text()
QA_TOKEN = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", CREDS, re.S).group(1).strip()
ROBERTO = "116999883863488150073"

CREATED_USERS, CREATED_CONVS, CREATED_TOKENS = [], [], []
LOOP = asyncio.new_event_loop()


def now():
    return datetime.now(timezone.utc)


def mk_user(uid, status="approved", role="member"):
    mdb.users.replace_one({"_id": uid}, {"_id": uid, "email": f"{uid}@zapflow.test", "name": f"TEST {uid}",
                                         "status": status, "role": role, "created_at": "2000-01-01T00:00:00+00:00",
                                         "available": True}, upsert=True)
    CREATED_USERS.append(uid)
    tok = "TEST_" + secrets.token_urlsafe(16)
    mdb.sessions.insert_one({"token": tok, "user_id": uid, "created_at": now().isoformat(),
                             "expires_at": (now() + timedelta(hours=2)).isoformat()})
    s = requests.Session()
    s.cookies.set("session_token", tok)
    return s


@pytest.fixture(scope="module")
def admin():
    s = requests.Session()
    s.cookies.set("session_token", QA_TOKEN)
    return s


def invite(admin, email, name="TEST Invitee", role="member"):
    r = admin.post(f"{API}/admin/users", json={"name": name, "email": email, "role": role})
    if r.status_code == 200:
        CREATED_USERS.append(r.json()["id"])
    return r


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
    for t in CREATED_TOKENS:
        mdb.sessions.delete_many({"token": t})
    assert mdb.users.find_one({"_id": ROBERTO}) == roberto_before, "Roberto record changed!"


class TestInviteCrud:
    def test_create_invite_persisted(self, admin):
        r = invite(admin, "TEST_It8.Create@Zapflow.Test", name="  TEST Maria Silva ", role="admin")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"].startswith("invite-") and d["email"] == "test_it8.create@zapflow.test"
        assert d["name"] == "TEST Maria Silva" and d["role"] == "admin" and d["status"] == "approved" and d["invited"] is True
        doc = mdb.users.find_one({"_id": d["id"]})
        assert doc["invited"] is True and doc["status"] == "approved" and doc["invited_by"] == "test-user"
        listed = {u["id"]: u for u in admin.get(f"{API}/admin/users").json()}
        assert listed[d["id"]]["invited"] is True

    def test_duplicate_409_case_insensitive(self, admin):
        assert invite(admin, "test_it8.dup@zapflow.test").status_code == 200
        assert invite(admin, "TEST_IT8.DUP@ZAPFLOW.TEST").status_code == 409
        # existing real user email also blocked
        assert invite(admin, "qa@zapflow.test").status_code == 409

    @pytest.mark.parametrize("body", [
        {"name": "TEST ok", "email": "not-an-email"}, {"name": "T", "email": "test_it8.v@zapflow.test"},
        {"name": "TEST ok", "email": "test_it8.v2@zapflow.test", "role": "owner"}, {"email": "test_it8.v3@zapflow.test"}])
    def test_validation_422(self, admin, body):
        r = admin.post(f"{API}/admin/users", json=body)
        assert r.status_code == 422, r.text

    def test_whitespace_name_rejected(self, admin):
        r = invite(admin, "test_it8.ws@zapflow.test", name="    ")
        print("whitespace-only name ->", r.status_code, r.text[:120])
        assert r.status_code == 422

    def test_auth_guards(self, admin):
        member = mk_user("test-it8-member")
        pend = mk_user("test-it8-pend", status="pending")
        body = {"name": "TEST x", "email": "test_it8.guard@zapflow.test"}
        assert member.post(f"{API}/admin/users", json=body).status_code == 403
        assert pend.post(f"{API}/admin/users", json=body).status_code == 403
        assert requests.post(f"{API}/admin/users", json=body).status_code == 401
        assert member.put(f"{API}/admin/users/test-it8-member", json={"name": "TEST hacked"}).status_code == 403
        assert member.delete(f"{API}/admin/users/test-it8-member").status_code == 403
        assert requests.put(f"{API}/admin/users/x", json={"name": "xx"}).status_code == 401
        assert requests.delete(f"{API}/admin/users/x").status_code == 401
        assert mdb.users.count_documents({"email": "test_it8.guard@zapflow.test"}) == 0

    def test_edit_name_and_conversations(self, admin):
        mk_user("test-it8-edit")
        sim = admin.post(f"{API}/conversations/simulate", json={"text": "TEST_it8 edit", "customer_name": "TEST_it8"})
        cid = sim.json()["conversation_id"]
        CREATED_CONVS.append(cid)
        assert admin.post(f"{API}/conversations/{cid}/assign", json={"user_id": "test-it8-edit"}).status_code == 200
        r = admin.put(f"{API}/admin/users/test-it8-edit", json={"name": "TEST Novo Nome"})
        assert r.status_code == 200 and r.json()["name"] == "TEST Novo Nome"
        assert mdb.users.find_one({"_id": "test-it8-edit"})["name"] == "TEST Novo Nome"
        assert mdb.conversations.find_one({"_id": cid})["assigned_to_name"] == "TEST Novo Nome"
        assert admin.put(f"{API}/admin/users/nope-xyz", json={"name": "TEST abc"}).status_code == 404
        assert admin.put(f"{API}/admin/users/test-it8-edit", json={"name": "a"}).status_code == 422

    def test_edit_invite_name(self, admin):
        iid = invite(admin, "test_it8.editinv@zapflow.test").json()["id"]
        r = admin.put(f"{API}/admin/users/{iid}", json={"name": "TEST Renamed", "email": "x@y.z", "role": "admin"})
        assert r.status_code == 200
        doc = mdb.users.find_one({"_id": iid})
        assert doc["name"] == "TEST Renamed" and doc["email"] == "test_it8.editinv@zapflow.test" and doc["role"] == "member"

    def test_delete_only_invites(self, admin):
        iid = invite(admin, "test_it8.del@zapflow.test").json()["id"]
        assert admin.delete(f"{API}/admin/users/{iid}").status_code == 200
        assert mdb.users.find_one({"_id": iid}) is None
        assert admin.delete(f"{API}/admin/users/{iid}").status_code == 404
        mk_user("test-it8-real")
        assert admin.delete(f"{API}/admin/users/test-it8-real").status_code == 404
        assert mdb.users.find_one({"_id": "test-it8-real"}) is not None
        assert admin.delete(f"{API}/admin/users/test-user").status_code == 404


class TestInviteExclusions:
    def test_not_in_team_and_not_assignable(self, admin):
        iid = invite(admin, "test_it8.team@zapflow.test").json()["id"]
        assert iid not in [u["id"] for u in admin.get(f"{API}/team").json()]
        sim = admin.post(f"{API}/conversations/simulate", json={"text": "TEST_it8 assign", "customer_name": "TEST_it8a"})
        cid = sim.json()["conversation_id"]
        CREATED_CONVS.append(cid)
        assert admin.post(f"{API}/conversations/{cid}/assign", json={"user_id": iid}).status_code == 404

    def test_never_auto_distributed(self, admin):
        ids = {invite(admin, f"test_it8.dist{i}@zapflow.test").json()["id"] for i in range(3)}
        # make invites the "oldest" so round-robin/least-busy would pick them first if not filtered
        mdb.users.update_many({"_id": {"$in": list(ids)}}, {"$set": {"created_at": "1990-01-01T00:00:00+00:00"}})
        assigned = []
        for i in range(5):
            r = admin.post(f"{API}/conversations/simulate", json={"text": f"TEST_it8 dist {i}", "customer_name": f"TEST_it8d{i}"})
            cid = r.json()["conversation_id"]
            CREATED_CONVS.append(cid)
            assigned.append(mdb.conversations.find_one({"_id": cid}).get("assigned_to"))
        print("assigned:", assigned)
        assert not (set(assigned) & ids)

    def test_invited_admin_not_counted_for_last_admin(self, admin):
        admins = mdb.users.count_documents({"role": "admin", "status": {"$nin": ["pending", "blocked"]}, "invited": {"$ne": True}})
        if admins != 1:
            pytest.skip(f"{admins} real approved admins")
        invite(admin, "test_it8.invadmin@zapflow.test", role="admin")
        r = admin.post(f"{API}/admin/users/test-user/role", json={"role": "member"})
        assert r.status_code == 409
        assert mdb.users.find_one({"_id": "test-user"})["role"] == "admin"

    def test_invited_admin_can_be_changed_to_member(self, admin):
        """Edit dialog calls /role on invite; with a single real admin this should still be allowed."""
        iid = invite(admin, "test_it8.invadm2@zapflow.test", role="admin").json()["id"]
        r = admin.post(f"{API}/admin/users/{iid}/role", json={"role": "member"})
        print("invited admin -> member:", r.status_code, r.text[:150])
        assert r.status_code == 200


# ---------------- First-login merge (in-process, mocked Emergent session-data call) ----------------
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def run_login(monkeypatch, identity):
    import server

    class FakeResp:
        status_code = 200

        def json(self):
            return identity

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, *a, **k):
            return FakeResp()

    monkeypatch.setattr(server, "httpx", types.SimpleNamespace(AsyncClient=FakeClient, HTTPError=httpx.HTTPError))
    CREATED_TOKENS.append(identity["session_token"])
    CREATED_USERS.append(identity["id"])

    async def go():
        transport = httpx.ASGITransport(app=server.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
            r = await c.post("/api/auth/session", json={"session_id": "sid-x"})
            me = await c.get("/api/auth/me", cookies={"session_token": identity["session_token"]})
            conv = await c.get("/api/conversations", cookies={"session_token": identity["session_token"]})
            return r, me, conv
    return LOOP.run_until_complete(go())


class TestFirstLoginMerge:
    def test_invite_merge(self, admin, monkeypatch):
        iid = invite(admin, "maria+test_it8@empresa.com", name="TEST Maria Admin-Given", role="admin").json()["id"]
        ident = {"id": "test-it8-ext-123", "email": "MARIA+Test_It8@Empresa.com", "name": "Google Name",
                 "picture": "x", "session_token": fake_token("abc")}
        r, me, conv = run_login(monkeypatch, ident)
        assert r.status_code == 200, r.text
        assert mdb.users.find_one({"_id": iid}) is None
        doc = mdb.users.find_one({"_id": "test-it8-ext-123"})
        assert doc["name"] == "TEST Maria Admin-Given" and doc["role"] == "admin" and doc["status"] == "approved"
        assert "invited" not in doc and doc["email"] == "maria+test_it8@empresa.com"
        m = me.json()
        assert me.status_code == 200 and m["name"] == "TEST Maria Admin-Given" and m["invited"] is False and m["role"] == "admin"
        assert conv.status_code == 200
        # second login: name not overwritten
        ident2 = dict(ident, name="Other Google Name", session_token=fake_token("abc2"))
        r2, me2, _ = run_login(monkeypatch, ident2)
        assert r2.status_code == 200 and me2.json()["name"] == "TEST Maria Admin-Given" and me2.json()["role"] == "admin"
        # now visible in team
        assert "test-it8-ext-123" in [u["id"] for u in admin.get(f"{API}/team").json()]

    def test_not_invited_is_pending(self, monkeypatch):
        ident = {"id": "test-it8-ext-456", "email": "test_it8.stranger@empresa.com", "name": "TEST Stranger",
                 "picture": "x", "session_token": fake_token("def")}
        r, me, conv = run_login(monkeypatch, ident)
        assert r.status_code == 200
        assert me.json()["status"] == "pending" and me.json()["role"] == "member" and me.json()["name"] == "TEST Stranger"
        assert conv.status_code == 403

    def test_admin_email_login(self, monkeypatch):
        monkeypatch.setenv("ADMIN_EMAIL", "test_it8.boss@empresa.com")
        ident = {"id": "test-it8-ext-789", "email": "TEST_IT8.Boss@empresa.com", "name": "TEST Boss",
                 "picture": "x", "session_token": fake_token("ghi")}
        r, me, conv = run_login(monkeypatch, ident)
        assert r.status_code == 200
        assert me.json()["role"] == "admin" and me.json()["status"] == "approved"
        assert conv.status_code == 200


class TestAdminCountExcludesInvites:
    def test_admin_count_unchanged_by_invited_admin(self, admin):
        import server
        before = LOOP.run_until_complete(server._admin_count())
        invite(admin, "test_it8.cnt@zapflow.test", role="admin")
        after = LOOP.run_until_complete(server._admin_count())
        assert before == after
