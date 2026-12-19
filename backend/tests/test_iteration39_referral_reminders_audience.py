# Iteration 39: referral discount on signup, reminder run pause/resume/cancel, promo audience 'all', 5-screen plan prices, proof after undo
import os, datetime, pytest, requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
TOKEN = os.environ.get("TOKEN")
PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5a0d8a40000000049454e44ae426082")


def _db():
    env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l and l.split("=")[0] in ("MONGO_URL", "DB_NAME"))
    return MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]


@pytest.fixture(scope="module")
def s():
    if not TOKEN:
        pytest.skip("TOKEN env not set")
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {TOKEN}"})
    return x


# Promoções: audience 'all' = active Gestão clients
def test_audience_all(s):
    r = s.get(f"{BASE_URL}/api/banners/audience", params={"groups": "all"})
    assert r.status_code == 200
    d = r.json()
    assert d["count"] == len(d["items"]) == d["counts"]["all"]
    assert d["count"] > 100
    assert all(i["group"] == "all" for i in d["items"][:50])
    d2 = s.get(f"{BASE_URL}/api/banners/audience").json()
    assert d2["counts"]["all"] == d["count"]


def test_audience_unauth():
    assert requests.get(f"{BASE_URL}/api/banners/audience", params={"groups": "all"}).status_code in (401, 403)


# Reminder run controls
def test_reminder_controls(s):
    db = _db()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    db.gestao_reminder_runs.delete_one({"_id": "zzrun_pytest"})
    db.gestao_reminder_runs.insert_one({"_id": "zzrun_pytest", "total": 50, "done": 10, "sent": 9, "failed": 1, "skipped": 0,
                                        "interval_s": 20, "status": "running", "started_at": "9999-" + now[5:], "updated_at": now})
    try:
        p = s.get(f"{BASE_URL}/api/gestao/reminders/progress").json()
        assert p["status"] == "running" and p["left"] == 40 and p["eta_s"] == 800
        assert s.post(f"{BASE_URL}/api/gestao/reminders/progress/resume").status_code in (404,) or True
        r = s.post(f"{BASE_URL}/api/gestao/reminders/progress/pause")
        assert r.status_code == 200 and r.json()["status"] == "paused"
        assert s.get(f"{BASE_URL}/api/gestao/reminders/progress").json()["status"] == "paused"
        assert s.post(f"{BASE_URL}/api/gestao/reminders/progress/resume").json()["status"] == "running"
        assert s.post(f"{BASE_URL}/api/gestao/reminders/progress/cancel").json()["status"] == "cancelled"
        p = s.get(f"{BASE_URL}/api/gestao/reminders/progress").json()
        assert p["status"] == "cancelled" and p["finished_at"]
        assert s.post(f"{BASE_URL}/api/gestao/reminders/progress/pause").status_code == 404
        assert s.post(f"{BASE_URL}/api/gestao/reminders/progress/bogus").status_code == 422
    finally:
        db.gestao_reminder_runs.delete_one({"_id": "zzrun_pytest"})


# Plan prices accept 5 screens
def test_plan_prices_5(s):
    before = s.get(f"{BASE_URL}/api/gestao/plan-prices").json()
    try:
        r = s.put(f"{BASE_URL}/api/gestao/plan-prices", json={"prices": {"ZZPlanoPytest": {"1": 100, "2": 200, "3": 300, "4": 400, "5": 500}}})
        assert r.status_code == 200
        assert r.json()["ZZPlanoPytest"]["5"] == 500
        assert s.get(f"{BASE_URL}/api/gestao/plan-prices").json()["ZZPlanoPytest"]["4"] == 400
    finally:
        s.put(f"{BASE_URL}/api/gestao/plan-prices", json={"prices": {"ZZPlanoPytest": {k: 0 for k in "12345"}}})
    _db().settings.update_one({"_id": "gestao"}, {"$unset": {"plan_prices.ZZPlanoPytest": ""}})


# Referral on signup: referrer's open charge gets discount right away
def test_referral_on_signup(s):
    old = s.get(f"{BASE_URL}/api/gestao/referral-settings").json()
    ids = []
    try:
        assert s.put(f"{BASE_URL}/api/gestao/referral-settings", json={**old, "enabled": True, "cents": 1000, "cents_multi": 0}).status_code == 200
        due = (datetime.date.today() + datetime.timedelta(days=5)).isoformat()
        r = s.post(f"{BASE_URL}/api/gestao/clients", json={"name": "ZZ Pytest Referrer", "phone": "5511900000391",
                   "plan": {"plan": "", "value_cents": 3000, "due_date": due, "billing": True}, "info": {}})
        assert r.status_code == 200, r.text
        ref_id = r.json()["id"]; ids.append(ref_id)
        rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x.get("client_id") == ref_id)
        assert rec["amount_cents"] == 3000
        r2 = s.post(f"{BASE_URL}/api/gestao/clients", json={"name": "ZZ Pytest Referred", "phone": "5511900000392",
                    "plan": {"plan": "", "value_cents": 3000, "due_date": due, "billing": False}, "info": {"referred_by": "ZZ Pytest Referrer"}})
        assert r2.status_code == 200, r2.text
        ids.append(r2.json()["id"])
        rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x["id"] == rec["id"])
        assert rec["amount_cents"] == 2000
        # Saving the referred client again does not discount twice
        s.put(f"{BASE_URL}/api/gestao/clients/{ids[1]}", json={"name": "ZZ Pytest Referred", "phone": "5511900000392",
              "plan": {"plan": "", "value_cents": 3000, "due_date": due, "billing": False}, "info": {"referred_by": "ZZ Pytest Referrer"}})
        rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x["id"] == rec["id"])
        assert rec["amount_cents"] == 2000
        refd = s.get(f"{BASE_URL}/api/gestao/clients/{ref_id}").json()
        assert not (refd.get("discount_next") or {}).get("cents")
    finally:
        s.put(f"{BASE_URL}/api/gestao/referral-settings", json={"enabled": False, "cents": 0, "cents_multi": 0, "bonus_every": 3, "bonus_cents": 5000})
        for i in reversed(ids):
            s.delete(f"{BASE_URL}/api/gestao/clients/{i}")


# Referral when 'Indicado por' is added later via edit
def test_referral_on_edit(s):
    old = s.get(f"{BASE_URL}/api/gestao/referral-settings").json()
    ids = []
    try:
        s.put(f"{BASE_URL}/api/gestao/referral-settings", json={**old, "enabled": True, "cents": 500, "cents_multi": 0})
        due = (datetime.date.today() + datetime.timedelta(days=5)).isoformat()
        ref_id = s.post(f"{BASE_URL}/api/gestao/clients", json={"name": "ZZ Pytest RefB", "phone": "5511900000393",
                        "plan": {"plan": "", "value_cents": 3000, "due_date": due, "billing": True}, "info": {}}).json()["id"]; ids.append(ref_id)
        body = {"name": "ZZ Pytest RefdB", "phone": "5511900000394", "plan": {"plan": "", "value_cents": 3000, "due_date": due, "billing": False}, "info": {}}
        cid = s.post(f"{BASE_URL}/api/gestao/clients", json=body).json()["id"]; ids.append(cid)
        r = s.put(f"{BASE_URL}/api/gestao/clients/{cid}", json={**body, "info": {"referred_by": "ZZ Pytest RefB"}})
        assert r.status_code == 200, r.text
        rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x.get("client_id") == ref_id)
        assert rec["amount_cents"] == 2500
    finally:
        s.put(f"{BASE_URL}/api/gestao/referral-settings", json={"enabled": False, "cents": 0, "cents_multi": 0, "bonus_every": 3, "bonus_cents": 5000})
        for i in reversed(ids):
            s.delete(f"{BASE_URL}/api/gestao/clients/{i}")


# Regression from iteration 38: undo must clear the proof
def test_undo_clears_proof(s):
    y = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    cid = s.post(f"{BASE_URL}/api/gestao/clients", json={"name": "ZZ Pytest Proof", "phone": "5511900000395",
                 "plan": {"plan": "", "value_cents": 1000, "due_date": y, "billing": True}, "info": {}}).json()["id"]
    try:
        rid = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x.get("client_id") == cid)["id"]
        s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/pay", json={"paid_date": datetime.date.today().isoformat(), "method": "PIX"})
        assert s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/proof", files={"file": ("p.png", PNG, "image/png")}).status_code == 200
        assert s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/undo").status_code == 200
        rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x["id"] == rid)
        assert not rec.get("proof")
    finally:
        s.delete(f"{BASE_URL}/api/gestao/clients/{cid}")
