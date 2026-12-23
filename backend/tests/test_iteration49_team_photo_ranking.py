# Iteration 49: Team ranking (GET /api/metrics/ranking), resolved_by on status, assign regression
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ADMIN = os.environ.get("ADMIN_TOKEN")
MEMBER = os.environ.get("MEMBER_TOKEN")
CONV = "63f67801-170b-41a9-9d34-85d16b0ff379"  # open + unassigned in preview data


def h(t):
    return {"Authorization": f"Bearer {t}"}


def ranking(month="", tok=ADMIN):
    r = requests.get(f"{API}/metrics/ranking", params={"month": month}, headers=h(tok), timeout=20)
    assert r.status_code == 200, r.text
    return r.json()


def conv_list():
    r = requests.get(f"{API}/conversations", headers=h(ADMIN), timeout=20)
    assert r.status_code == 200
    return {c["id"]: c for c in r.json()}


@pytest.fixture(scope="module")
def ids():
    if not ADMIN or not MEMBER:
        pytest.skip("tokens missing")
    me = requests.get(f"{API}/team", headers=h(ADMIN), timeout=20).json()
    by_email = {u["email"]: u["id"] for u in me}
    return by_email


# Ranking endpoint
class TestRanking:
    def test_requires_auth(self):
        assert requests.get(f"{API}/metrics/ranking", timeout=20).status_code == 401

    def test_current_month_shape(self, ids):
        d = ranking()
        assert len(d["month"]) == 7 and d["month"][4] == "-"
        assert isinstance(d["rows"], list) and len(d["rows"]) >= 2
        assert d["total"] == sum(r["closed"] for r in d["rows"])
        for r in d["rows"]:
            assert {"id", "name", "email", "picture", "closed"} <= set(r)
        closed = [r["closed"] for r in d["rows"]]
        assert closed == sorted(closed, reverse=True)

    def test_november_roberto(self, ids):
        d = ranking("2026-11")
        assert d["month"] == "2026-11"
        rob = next(r for r in d["rows"] if r["email"] == "robertoosacruz@gmail.com")
        assert rob["closed"] == 1 and d["rows"][0]["id"] == rob["id"]
        assert rob["picture"]

    def test_member_can_access(self, ids):
        assert ranking("", MEMBER)["rows"]

    def test_bad_format_422(self, ids):
        r = requests.get(f"{API}/metrics/ranking", params={"month": "abc"}, headers=h(ADMIN), timeout=20)
        assert r.status_code == 422

    def test_invalid_month_13_not_500(self, ids):
        r = requests.get(f"{API}/metrics/ranking", params={"month": "2026-13"}, headers=h(ADMIN), timeout=20)
        assert r.status_code in (400, 422), f"got {r.status_code}"


# Assign + resolve flow (reverted at the end)
class TestAssignResolveFlow:
    def test_assign_resolve_counts_for_resolver(self, ids):
        member_id = ids["qa-member+clerk_test@example.com"]
        orig = conv_list()[CONV]
        before = {r["id"]: r["closed"] for r in ranking()["rows"]}
        try:
            r = requests.post(f"{API}/conversations/{CONV}/assign", json={"user_id": member_id}, headers=h(ADMIN), timeout=20)
            assert r.status_code == 200
            c = conv_list()[CONV]
            assert c["assigned_to"] == member_id and c["assigned_to_name"] == "QA Member"
            # admin resolves -> counted for admin (resolver), not assignee
            r = requests.post(f"{API}/conversations/{CONV}/status", json={"status": "resolved"}, headers=h(ADMIN), timeout=20)
            assert r.status_code == 200
            admin_id = ids["qa-admin+clerk_test@example.com"]
            after = {r["id"]: r["closed"] for r in ranking()["rows"]}
            assert after[admin_id] == before[admin_id] + 1
            assert after[member_id] == before[member_id]
            # member re-resolves -> moves to member
            requests.post(f"{API}/conversations/{CONV}/status", json={"status": "open"}, headers=h(ADMIN), timeout=20)
            r = requests.post(f"{API}/conversations/{CONV}/status", json={"status": "resolved"}, headers=h(MEMBER), timeout=20)
            assert r.status_code == 200
            after2 = {r["id"]: r["closed"] for r in ranking()["rows"]}
            assert after2[member_id] == before[member_id] + 1
            assert after2[admin_id] == before[admin_id]
        finally:
            requests.post(f"{API}/conversations/{CONV}/status", json={"status": orig["status"]}, headers=h(ADMIN), timeout=20)
            requests.post(f"{API}/conversations/{CONV}/assign", json={"user_id": orig.get("assigned_to")}, headers=h(ADMIN), timeout=20)
        final = conv_list()[CONV]
        assert final["status"] == orig["status"] and final.get("assigned_to") == orig.get("assigned_to")
        assert {r["id"]: r["closed"] for r in ranking()["rows"]} == before
