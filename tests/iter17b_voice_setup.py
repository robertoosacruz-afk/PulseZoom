# Iteration 17 retest setup: fresh tickets + two local TEST conversations (A,B) via simulate
import json, os, re, subprocess, uuid
import requests
from dotenv import load_dotenv
load_dotenv("/app/frontend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
out = subprocess.run(["python", "/app/scripts/seed_test_session.py"], cwd="/app/backend", capture_output=True, text=True).stdout
toks = re.findall(r"TOKEN=(\S+)", out); tickets = re.findall(r"TICKET=(\S+)", out)
s = requests.Session(); s.headers["Authorization"] = f"Bearer {toks[0]}"
cids = []
for n in ("A", "B"):
    phone = "55119" + str(uuid.uuid4().int)[:8]
    cids.append(s.post(f"{API}/conversations/simulate", json={"customer_name": f"TEST_Voice17{n}", "customer_phone": phone, "text": f"TEST_Voice17{n} oi"}).json()["conversation_id"])
json.dump({"tickets": tickets, "token": toks[0], "cids": cids}, open("/tmp/iter17b.json", "w"))
print(json.dumps({"cids": cids, "ticket": tickets[0]}))
