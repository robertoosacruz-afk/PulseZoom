# Iteration 14: Clerk (email+password) auth - 401/403 gating, pending signup approval, invite linking, __session cookie
import os
import re
import uuid
import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
SK = os.environ["CLERK_SECRET_KEY"]
CLERK = "https://api.clerk.com/v1"
CH = {"Authorization": "Bearer " + SK, "Content-Type": "application/json", "User-Agent": "zapflow-qa-tests"}
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _tokens():
    txt = open("/tmp/qa_tokens.txt").read()
    toks = re.findall(r"TOKEN=(\S+)", txt)
    return {"admin": toks[0], "member": toks[1]}


def bapi(method, path, body=None):
    r = requests.request(method, CLERK + path, json=body, headers=CH, timeout=20)
    r.raise_for_status()
    return r.json()


def new_clerk_user(email):
    u = bapi("POST", "/users", {"email_address": [email], "password": "ZapFlow-QA-" + uuid.uuid4().hex, "skip_password_checks": True})
    s = bapi("POST", "/sessions", {"user_id": u["id"]})
    jwt = bapi("POST", f"/sessions/{s['id']}/tokens", {"expires_in_seconds": 600})["jwt"]
    return u["id"], jwt


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def tok():
    return _tokens()


class TestGating:
    @pytest.mark.parametrize("path", ["/auth/me", "/conversations", "/servers", "/contacts", "/admin/users", "/team"])
    def test_no_token_401(self, path):
        r = requests.get(API + path, timeout=20)
        assert r.status_code == 401, r.text

    def test_invalid_token_401(self):
        r = requests.get(API + "/auth/me", headers=h("garbage.token.value"), timeout=20)
        assert r.status_code == 401

    def test_clerk_config(self):
        d = requests.get(API + "/clerk/config", timeout=20).json()
        assert d["enabled"] is True and d["publishable_key"].startswith("pk_test_") and d["proxy_url"] == ""

    @pytest.mark.parametrize("path", ["/conversations", "/servers", "/contacts", "/admin/users", "/team"])
    def test_admin_200(self, tok, path):
        r = requests.get(API + path, headers=h(tok["admin"]), timeout=20)
        assert r.status_code == 200, r.text

    def test_admin_me(self, tok):
        d = requests.get(API + "/auth/me", headers=h(tok["admin"]), timeout=20).json()
        assert d["email"] == "qa-admin+clerk_test@example.com" and d["role"] == "admin" and d["status"] == "approved"

    def test_member_me_and_403_admin(self, tok):
        d = requests.get(API + "/auth/me", headers=h(tok["member"]), timeout=20).json()
        assert d["role"] == "member" and d["status"] == "approved"
        assert requests.get(API + "/admin/users", headers=h(tok["member"]), timeout=20).status_code == 403
        assert requests.get(API + "/conversations", headers=h(tok["member"]), timeout=20).status_code == 200

    def test_session_cookie_auth(self, tok):
        r = requests.get(API + "/auth/me", cookies={"__session": tok["admin"]}, timeout=20)
        assert r.status_code == 200 and r.json()["role"] == "admin"


class TestNewUserPending:
    def test_signup_pending_then_approved(self, tok):
        email = f"test-pend-{uuid.uuid4().hex[:6]}+clerk_test@example.com"
        cid, jwt = new_clerk_user(email)
        try:
            r = requests.get(API + "/auth/me", headers=h(jwt), timeout=20)
            assert r.status_code == 200, r.text
            me = r.json()
            assert me["status"] == "pending" and me["role"] == "member" and me["id"] == cid and me["email"] == email
            for p in ["/conversations", "/servers", "/contacts", "/team"]:
                assert requests.get(API + p, headers=h(jwt), timeout=20).status_code == 403, p
            # listed for admin
            ids = [u["id"] for u in requests.get(API + "/admin/users", headers=h(tok["admin"]), timeout=20).json()]
            assert cid in ids
            r = requests.post(API + f"/admin/users/{cid}/status", json={"status": "approved"}, headers=h(tok["admin"]), timeout=20)
            assert r.status_code == 200 and r.json()["status"] == "approved"
            assert requests.get(API + "/conversations", headers=h(jwt), timeout=20).status_code == 200
            # block -> 403
            requests.post(API + f"/admin/users/{cid}/status", json={"status": "blocked"}, headers=h(tok["admin"]), timeout=20)
            assert requests.get(API + "/conversations", headers=h(jwt), timeout=20).status_code == 403
        finally:
            bapi("DELETE", f"/users/{cid}")
            mdb.users.delete_one({"clerk_id": cid})
            mdb.users.delete_one({"_id": cid})


class TestInviteLinking:
    def test_invite_then_first_signin_links(self, tok):
        tag = uuid.uuid4().hex[:6]
        email = f"test-inv-{tag}+clerk_test@example.com"
        r = requests.post(API + "/admin/users", json={"name": f"TEST_ Invite {tag}", "email": email.upper(), "role": "member"},
                          headers=h(tok["admin"]), timeout=20)
        assert r.status_code == 200, r.text
        inv = r.json()
        assert inv["invited"] is True and inv["email"] == email
        cid = None
        try:
            cid, jwt = new_clerk_user(email)
            me = requests.get(API + "/auth/me", headers=h(jwt), timeout=20).json()
            assert me["id"] == inv["id"], me
            assert me["invited"] is False and me["status"] == "approved" and me["name"] == f"TEST_ Invite {tag}"
            assert requests.get(API + "/conversations", headers=h(jwt), timeout=20).status_code == 200
            # second call stable
            assert requests.get(API + "/auth/me", headers=h(jwt), timeout=20).json()["id"] == inv["id"]
            # duplicate invite rejected
            assert requests.post(API + "/admin/users", json={"name": "TEST_ Dup", "email": email, "role": "member"},
                                 headers=h(tok["admin"]), timeout=20).status_code == 409
        finally:
            if cid:
                bapi("DELETE", f"/users/{cid}")
            mdb.users.delete_one({"_id": inv["id"]})
