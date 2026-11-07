# Iteration 9: name trimming/validation, last-admin guard skipping invites, create_session merge race/ADMIN_EMAIL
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

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
QA_TOKEN = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->",
                     Path("/app/memory/test_credentials.md").read_text(), re.S).group(1).strip()
REAL_IDS = ["116999883863488150073", "114998659863721628825", "test-user"]

CREATED_USERS, CREATED_TOKENS = [], []
LOOP = asyncio.new_event_loop()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def now():
    return datetime.now(timezone.utc)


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
    before = {i: mdb.users.find_one({"_id": i}, {"presence": 0, "updated_at": 0}) for i in REAL_IDS}
    yield
    for uid in CREATED_USERS:
        mdb.sessions.delete_many({"user_id": uid})
        mdb.users.delete_one({"_id": uid})
    for t in CREATED_TOKENS:
        mdb.sessions.delete_many({"token": t})
    after = {i: mdb.users.find_one({"_id": i}, {"presence": 0, "updated_at": 0}) for i in REAL_IDS}
    assert before == after, "Real user records changed!"


# ---------- name validation / normalisation ----------
class TestNames:
    @pytest.mark.parametrize("name", ["    ", "A", "  A  ", "\t\n ", ""])
    def test_create_bad_name_422(self, admin, name):
        r = invite(admin, f"test_it9.bad{secrets.token_hex(3)}@zapflow.test", name=name)
        assert r.status_code == 422, r.text

    def test_create_name_collapsed(self, admin):
        r = invite(admin, "test_it9.norm@zapflow.test", name="  Maria   Souza ")
        assert r.status_code == 200, r.text
        assert r.json()["name"] == "Maria Souza"
        assert mdb.users.find_one({"_id": r.json()["id"]})["name"] == "Maria Souza"

    def test_edit_name_rules(self, admin):
        iid = invite(admin, "test_it9.edit@zapflow.test").json()["id"]
        for bad in ["   ", "x", " x "]:
            assert admin.put(f"{API}/admin/users/{iid}", json={"name": bad}).status_code == 422
        r = admin.put(f"{API}/admin/users/{iid}", json={"name": "  Joao    da  Silva  "})
        assert r.status_code == 200 and r.json()["name"] == "Joao da Silva"
        assert mdb.users.find_one({"_id": iid})["name"] == "Joao da Silva"


# ---------- in-process helpers ----------
def asgi(calls):
    import server

    async def go():
        transport = httpx.ASGITransport(app=server.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t", cookies={"session_token": QA_TOKEN}) as c:
            return [await c.post(u, json=b) for u, b in calls]
    return LOOP.run_until_complete(go())


# ---------- last-admin guard skipping invites (single real admin simulated by patching _admin_count -> 1) ----------
class TestLastAdminGuard:
    def test_invited_admin_role_and_status_with_one_admin(self, admin, monkeypatch):
        import server
        iid = invite(admin, "test_it9.invadm@zapflow.test", role="admin").json()["id"]

        async def one():
            return 1
        monkeypatch.setattr(server, "_admin_count", one)
        r_block, r_unblock, r_role = asgi([
            (f"/api/admin/users/{iid}/status", {"status": "blocked"}),
            (f"/api/admin/users/{iid}/status", {"status": "approved"}),
            (f"/api/admin/users/{iid}/role", {"role": "member"}),
        ])
        assert r_block.status_code == 200, r_block.text
        assert r_unblock.status_code == 200, r_unblock.text
        assert r_role.status_code == 200 and r_role.json()["role"] == "member", r_role.text
        assert mdb.users.find_one({"_id": iid})["role"] == "member"

    def test_single_real_admin_still_protected(self, monkeypatch):
        import server
        uid = "test-it9-realadmin"
        mdb.users.replace_one({"_id": uid}, {"_id": uid, "email": "test_it9.ra@zapflow.test", "name": "TEST RA",
                                             "role": "admin", "status": "approved", "created_at": now().isoformat()},
                              upsert=True)
        CREATED_USERS.append(uid)

        async def one():
            return 1
        monkeypatch.setattr(server, "_admin_count", one)
        r_role, r_status, r_pend = asgi([
            (f"/api/admin/users/{uid}/role", {"role": "member"}),
            (f"/api/admin/users/{uid}/status", {"status": "blocked"}),
            (f"/api/admin/users/{uid}/status", {"status": "pending"}),
        ])
        assert r_role.status_code == 409 and r_status.status_code == 409 and r_pend.status_code == 409
        d = mdb.users.find_one({"_id": uid})
        assert d["role"] == "admin" and d["status"] == "approved"

    def test_real_count_http_invite_demote(self, admin):
        iid = invite(admin, "test_it9.invadm3@zapflow.test", role="admin").json()["id"]
        r = admin.post(f"{API}/admin/users/{iid}/role", json={"role": "member"})
        assert r.status_code == 200 and r.json()["role"] == "member"


# ---------- create_session merge ----------
def fake_httpx(monkeypatch, identity):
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


def login(monkeypatch, identity):
    import server
    fake_httpx(monkeypatch, identity)

    async def go():
        transport = httpx.ASGITransport(app=server.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
            r = await c.post("/api/auth/session", json={"session_id": "sid"})
            me = await c.get("/api/auth/me", cookies={"session_token": identity["session_token"]})
            conv = await c.get("/api/conversations", cookies={"session_token": identity["session_token"]})
            return r, me, conv
    return LOOP.run_until_complete(go())


class TestMerge:
    def test_merge_keeps_admin_given_fields(self, admin, monkeypatch):
        iid = invite(admin, "test_it9.merge@empresa.com", name="TEST Nome Do Admin", role="admin").json()["id"]
        ident = {"id": "test-it9-ext-1", "email": "Test_It9.Merge@Empresa.com", "name": "Google",
                 "picture": "p", "session_token": "TEST_it9-tok-1"}
        r, me, conv = login(monkeypatch, ident)
        assert r.status_code == 200, r.text
        assert mdb.users.find_one({"_id": iid}) is None
        m = me.json()
        assert m["name"] == "TEST Nome Do Admin" and m["role"] == "admin" and m["status"] == "approved" and m["invited"] is False
        assert conv.status_code == 200

    def test_admin_email_member_invite_becomes_admin(self, admin, monkeypatch):
        monkeypatch.setenv("ADMIN_EMAIL", "test_it9.boss@empresa.com")
        iid = invite(admin, "test_it9.boss@empresa.com", name="TEST Chefe", role="member").json()["id"]
        ident = {"id": "test-it9-ext-2", "email": "TEST_IT9.BOSS@empresa.com", "name": "G",
                 "picture": "p", "session_token": "TEST_it9-tok-2"}
        r, me, conv = login(monkeypatch, ident)
        assert r.status_code == 200, r.text
        assert mdb.users.find_one({"_id": iid}) is None
        assert me.json()["role"] == "admin" and me.json()["status"] == "approved" and me.json()["name"] == "TEST Chefe"
        assert conv.status_code == 200

    def test_duplicate_key_race_no_500(self, admin, monkeypatch):
        """Simulate a concurrent merge inserting the external_id doc between the existence check and insert_one."""
        import server
        iid = invite(admin, "test_it9.race@empresa.com", name="TEST Corrida", role="admin").json()["id"]
        ext = "test-it9-ext-3"
        real_db = server.db

        class UsersProxy:
            def __init__(self, real):
                self.real, self.armed = real, True

            async def find_one(self, q, *a, **k):
                if self.armed and q == {"_id": ext}:
                    self.armed = False
                    await self.real.insert_one({"_id": ext, "email": "test_it9.race@empresa.com", "name": "TEST Corrida",
                                                "role": "admin", "status": "approved", "available": True,
                                                "created_at": now().isoformat()})
                    return None
                return await self.real.find_one(q, *a, **k)

            def __getattr__(self, n):
                return getattr(self.real, n)

        class DbProxy:
            def __init__(self, real):
                self.real, self.users = real, UsersProxy(real.users)

            def __getattr__(self, n):
                return getattr(self.real, n)

        proxy = DbProxy(real_db)
        monkeypatch.setattr(server, "db", proxy)
        ident = {"id": ext, "email": "test_it9.race@empresa.com", "name": "G", "picture": "p", "session_token": "TEST_it9-tok-3"}
        r, me, _ = login(monkeypatch, ident)
        assert proxy.users.armed is False, "race path not exercised"
        assert r.status_code == 200, r.text
        assert mdb.users.find_one({"_id": iid}) is None
        d = mdb.users.find_one({"_id": ext})
        assert d["role"] == "admin" and d["status"] == "approved" and d["name"] == "TEST Corrida"
        assert mdb.users.count_documents({"email": "test_it9.race@empresa.com"}) == 1

    def test_concurrent_double_login(self, admin, monkeypatch):
        import server
        iid = invite(admin, "test_it9.conc@empresa.com", name="TEST Concorrente", role="member").json()["id"]
        ident = {"id": "test-it9-ext-4", "email": "test_it9.conc@empresa.com", "name": "G", "picture": "p",
                 "session_token": "TEST_it9-tok-4"}
        fake_httpx(monkeypatch, ident)

        async def go():
            transport = httpx.ASGITransport(app=server.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
                return await asyncio.gather(*[c.post("/api/auth/session", json={"session_id": "s"}) for _ in range(4)])
        rs = LOOP.run_until_complete(go())
        assert [x.status_code for x in rs] == [200] * 4, [x.text for x in rs]
        assert mdb.users.find_one({"_id": iid}) is None
        d = mdb.users.find_one({"_id": "test-it9-ext-4"})
        assert d["name"] == "TEST Concorrente" and d["role"] == "member" and d["status"] == "approved"
        assert mdb.users.count_documents({"email": "test_it9.conc@empresa.com"}) == 1

    def test_not_invited_pending(self, monkeypatch):
        ident = {"id": "test-it9-ext-5", "email": "test_it9.stranger@empresa.com", "name": "TEST Stranger",
                 "picture": "p", "session_token": "TEST_it9-tok-5"}
        r, me, conv = login(monkeypatch, ident)
        assert r.status_code == 200
        assert me.json()["status"] == "pending" and me.json()["role"] == "member"
        assert conv.status_code == 403
