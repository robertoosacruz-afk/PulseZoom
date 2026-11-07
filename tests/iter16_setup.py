# Iteration 16 frontend test data setup: two TEST conversations with 32 msgs each, Meus assigned conversations
import json, os, re, subprocess, sys, uuid
import requests
from dotenv import load_dotenv
load_dotenv("/app/frontend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
out = subprocess.run(["python", "/app/scripts/seed_test_session.py"], cwd="/app/backend", capture_output=True, text=True).stdout
toks = re.findall(r"TOKEN=(\S+)", out); tickets = re.findall(r"TICKET=(\S+)", out)
s = requests.Session(); s.headers["Authorization"] = f"Bearer {toks[0]}"
me = s.get(f"{API}/auth/me").json()
data = {"admin_token": toks[0], "admin_ticket": tickets[0], "admin_id": me["id"], "admin_sig": me.get("signature_name"), "admin_name": me.get("name"), "convs": {}}
def new(name, n):
    phone = "55119" + str(uuid.uuid4().int)[:8]
    cid = s.post(f"{API}/conversations/simulate", json={"customer_name": name, "customer_phone": phone, "text": f"{name} msg 0"}).json()["conversation_id"]
    for i in range(1, n):
        s.post(f"{API}/conversations/simulate", json={"conversation_id": cid, "text": f"{name} msg {i} " + "lorem ipsum " * 5})
    return cid
if "--convs" in sys.argv:
    a = new("TEST_ScrollA", 32); b = new("TEST_ScrollB", 32)
    data["convs"] = {"A": a, "B": b}
    for c in (a, b):
        ms = s.get(f"{API}/conversations/{c}/messages").json()
        print(c, len(ms), ms[0].get("conversation_id"))
    # Meus: assign
    for st in ["open", "in_progress", "pending", "resolved"]:
        c = new(f"TEST_Meus_{st}", 1)
        s.post(f"{API}/conversations/{c}/assign", json={"user_id": me["id"]})
        s.post(f"{API}/conversations/{c}/status", json={"status": st, **({"note": "TEST pend"} if st == "pending" else {})})
        data["convs"][st] = c
    json.dump(data, open("/tmp/iter16.json", "w"))
else:
    d = json.load(open("/tmp/iter16.json")); d.update({k: data[k] for k in ("admin_token", "admin_ticket")}); json.dump(d, open("/tmp/iter16.json", "w"))
print(json.dumps({k: v for k, v in data.items() if "tok" not in k and "ticket" not in k}))
