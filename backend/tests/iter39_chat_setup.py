# Iteration 39: create 2 ZZ clients with an open monthly charge and a simulated (local, no WhatsApp) chat for each; or clean them up
import os, sys, json, datetime, requests
from pymongo import MongoClient
BASE = os.environ["BASE"].rstrip("/") + "/api"
H = {"Authorization": f"Bearer {open('/tmp/tok').read().strip()}"}
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if l.split("=")[0] in ("MONGO_URL", "DB_NAME"))
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
if sys.argv[1] == "create":
    out = []
    y = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    for n, ph in (("ZZ Iter39 ChatA", "5511900000397"), ("ZZ Iter39 ChatB", "5511900000398")):
        cid = requests.post(f"{BASE}/gestao/clients", json={"name": n, "phone": ph, "plan": {"plan": "Mensal", "value_cents": 1500, "due_date": y, "billing": True}, "info": {}}, headers=H).json()["id"]
        conv = requests.post(f"{BASE}/conversations/simulate", json={"text": "TEST oi", "customer_name": n, "customer_phone": "+" + ph}, headers=H).json()
        out.append({"cid": cid, "conv": conv["conversation_id"]})
    print(json.dumps(out))
elif sys.argv[1] == "clean":
    data = json.loads(sys.argv[2])
    for d in data:
        for r in db.gestao_receivables.find({"client_id": d["cid"], "status": "paid"}):
            print("undo", requests.post(f"{BASE}/gestao/receivables/{r['_id']}/undo", headers=H).status_code)
        print("del client", requests.delete(f"{BASE}/gestao/clients/{d['cid']}", headers=H).status_code)
        print("del conv", db.conversations.delete_one({"_id": d["conv"]}).deleted_count, db.messages.delete_many({"conversation_id": d["conv"]}).deleted_count)
