# Setup helper for iteration 38 UI tests: creates a TEST_ client with an overdue mensalidade
import os, sys, json, requests, datetime
BASE = os.environ["BASE"].rstrip("/") + "/api"
H = {"Authorization": f"Bearer {os.environ['TOKEN']}"}
cmd = sys.argv[1]
if cmd == "create":
    y = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    body = {"name": "TEST_Iter38 Proof", "phone": "5511900000038", "plan": {"plan": "", "value_cents": 1000, "due_date": y, "billing": True}, "info": {}}
    r = requests.post(f"{BASE}/gestao/clients", json=body, headers=H)
    print(r.status_code, r.text[:300])
    cid = r.json()["id"]
    recs = requests.get(f"{BASE}/gestao/receivables", params={"filter": "open"}, headers=H).json()
    mine = [x for x in recs if x.get("client_id") == cid]
    print(json.dumps({"cid": cid, "recs": [x["id"] for x in mine]}))
elif cmd == "get":
    print(requests.get(f"{BASE}{sys.argv[2]}", headers=H).text)
elif cmd == "delete":
    r = requests.delete(f"{BASE}/gestao/clients/{sys.argv[2]}", headers=H)
    print(r.status_code, r.text[:200])
