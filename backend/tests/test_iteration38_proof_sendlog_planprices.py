# Iteration 38: payment proof upload, send log, plan prices, summary plans/cancels, cash received_by_method
import os, datetime, pytest, requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
TOKEN = os.environ.get("TOKEN")
PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415478da63f8cf000003010100c9fe92ef0000000049454e44ae426082")


@pytest.fixture(scope="module")
def s():
    if not TOKEN:
        pytest.skip("TOKEN env not set (run seed_test_session.py)")
    x = requests.Session()
    x.headers.update({"Authorization": f"Bearer {TOKEN}"})
    return x


@pytest.fixture(scope="module")
def client_rec(s):
    y = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    r = s.post(f"{BASE_URL}/api/gestao/clients", json={"name": "TEST_Iter38 Pytest", "phone": "5511900000039",
               "plan": {"value_cents": 1200, "due_date": y, "billing": True}, "info": {}})
    assert r.status_code == 200
    cid = r.json()["id"]
    rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x.get("client_id") == cid)
    yield cid, rec["id"]
    s.post(f"{BASE_URL}/api/gestao/receivables/{rec['id']}/undo")
    s.delete(f"{BASE_URL}/api/gestao/clients/{cid}")


def test_unauth_send_log():
    assert requests.get(f"{BASE_URL}/api/gestao/send-log").status_code in (401, 403)


def test_proof_on_open_rec_404(s, client_rec):
    r = s.post(f"{BASE_URL}/api/gestao/receivables/{client_rec[1]}/proof", files={"file": ("p.png", PNG, "image/png")})
    assert r.status_code == 404


def test_pay_and_proof(s, client_rec):
    rid = client_rec[1]
    before = s.get(f"{BASE_URL}/api/gestao/cash/current").json()
    assert s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/pay", json={"paid_date": datetime.date.today().isoformat(), "method": "PIX"}).status_code == 200
    bad = s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/proof", files={"file": ("a.txt", b"hi", "text/plain")})
    assert bad.status_code == 400
    ok = s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/proof", files={"file": ("p.png", PNG, "image/png")})
    assert ok.status_code == 200 and ok.json()["file_id"]
    paid = [x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "paid"}).json() if x["id"] == rid]
    assert paid and paid[0]["proof"]["file_id"] == ok.json()["file_id"]
    after = s.get(f"{BASE_URL}/api/gestao/cash/current").json()
    if before and after:
        assert after["received_cents"] - before["received_cents"] == 1200
        assert after["received_by_method"].get("PIX", 0) - before["received_by_method"].get("PIX", 0) == 1200


def test_undo_clears_proof(s, client_rec):
    """Undo of a baixa should not leave the old proof on the reopened charge."""
    rid = client_rec[1]
    assert s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/undo").status_code == 200
    rec = next(x for x in s.get(f"{BASE_URL}/api/gestao/receivables", params={"filter": "open"}).json() if x["id"] == rid)
    assert not (rec.get("proof") or {}).get("file_id"), "proof survives undo"


def test_send_log_reminder_failed(s, client_rec):
    cid, rid = client_rec
    s.post(f"{BASE_URL}/api/gestao/receivables/{rid}/remind", json={})
    rows = s.get(f"{BASE_URL}/api/gestao/send-log", params={"status": "failed"}).json()
    mine = [x for x in rows if x.get("client_id") == cid]
    assert mine and mine[0]["ok"] is False and mine[0]["delivery"] == "failed"
    sent = s.get(f"{BASE_URL}/api/gestao/send-log", params={"status": "sent"}).json()
    assert all(x["ok"] for x in sent)


def test_summary_fields(s):
    d = s.get(f"{BASE_URL}/api/gestao/summary").json()
    assert isinstance(d["month_plans_cents"], int) and isinstance(d["month_client_cancels"], int)
    assert all("plans_cents" in m and "cancelled_count" in m for m in d["chart"])
