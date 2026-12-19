# Setup helper for iteration 39 UI tests (ZZ clients, fake reminder run, cleanup)
import os, sys, json, datetime, requests
from pymongo import MongoClient
BASE = os.environ["BASE"].rstrip("/") + "/api"
H = {"Authorization": f"Bearer {open('/tmp/tok').read().strip()}"}
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if l.split("=")[0] in ("MONGO_URL", "DB_NAME"))
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
cmd = sys.argv[1]
if cmd == "paid":
    y = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    cid = requests.post(f"{BASE}/gestao/clients", json={"name": "ZZ Iter39 Proof", "phone": "5511900000396", "plan": {"plan": "", "value_cents": 1000, "due_date": y, "billing": True},
                        "info": {"mac": "AA:BB:CC:DD:EE:FF", "device_key": "KEY-12345"}}, headers=H).json()["id"]
    rid = next(x for x in requests.get(f"{BASE}/gestao/receivables", params={"filter": "open"}, headers=H).json() if x.get("client_id") == cid)["id"]
    print(requests.post(f"{BASE}/gestao/receivables/{rid}/pay", json={"paid_date": datetime.date.today().isoformat(), "method": "PIX"}, headers=H).status_code)
    print(json.dumps({"cid": cid, "rid": rid}))
elif cmd == "run":
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    db.gestao_reminder_runs.delete_one({"_id": "zzrun"})
    db.gestao_reminder_runs.insert_one({"_id": "zzrun", "company_id": "company_1", "total": 50, "done": 10, "sent": 9, "failed": 1, "skipped": 0,
                                        "interval_s": 20, "status": "running", "started_at": now, "updated_at": now})
    print("inserted")
elif cmd == "rundel":
    print(db.gestao_reminder_runs.delete_one({"_id": "zzrun"}).deleted_count)
elif cmd == "undo":
    print(requests.post(f"{BASE}/gestao/receivables/{sys.argv[2]}/undo", headers=H).status_code)
elif cmd == "delete":
    print(requests.delete(f"{BASE}/gestao/clients/{sys.argv[2]}", headers=H).status_code)
elif cmd == "get":
    print(requests.get(f"{BASE}{sys.argv[2]}", headers=H).text[:3000])
