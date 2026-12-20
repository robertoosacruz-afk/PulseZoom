# Iteration 41 UI setup/cleanup: TEST install code with heartbeat, Gestão client + simulated chat, TEST app
import sys, json, re, datetime, requests
from pymongo import MongoClient
API = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL=")][0].rstrip("/") + "/api"
H = {"Authorization": "Bearer " + re.findall(r"TOKEN=(\S+)", open("/tmp/creds.txt").read())[0]}
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if l.split("=")[0] in ("MONGO_URL", "DB_NAME"))
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
if sys.argv[1] == "create":
    c = requests.post(f"{API}/releases/admin/codes", headers=H, json={"name": "TEST_iter41 UI VPS"}).json()
    requests.post(f"{API}/releases/heartbeat", headers={"Authorization": f"Bearer {c['code']}"}, json={"install_id": "TEST_iter41_ui", "domain": "test-iter41ui.example.com"})
    ph = "5511987650412"
    g = requests.post(f"{API}/gestao/clients", headers=H, json={"name": "TEST_iter41 UI Chat", "phone": ph,
                      "plan": {"plan": "Mensal", "value_cents": 1500, "due_date": datetime.date.today().isoformat(), "billing": True}, "info": {}}).json()
    conv = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST oi", "customer_name": "TEST_iter41 UI Chat", "customer_phone": "+" + ph}).json()
    a = requests.post(f"{API}/app-catalog", headers=H, json={"name": "TEST_iter41 UI App", "downloader": "111", "ntdown": "222", "link": "https://example.com/a"}).json()
    print(json.dumps({"code": c["id"], "gid": g["id"], "conv": conv["conversation_id"], "app": a["id"]}))
else:
    d = json.load(open("/tmp/iter41_ui.json"))
    print(db.install_codes.delete_one({"_id": d["code"]}).deleted_count, db.installs.delete_many({"_id": "TEST_iter41_ui"}).deleted_count)
    print(requests.delete(f"{API}/gestao/clients/{d['gid']}", headers=H).status_code)
    print(db.conversations.delete_one({"_id": d["conv"]}).deleted_count, db.messages.delete_many({"conversation_id": d["conv"]}).deleted_count)
    print(requests.delete(f"{API}/app-catalog/{d['app']}", headers=H).status_code)
