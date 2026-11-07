# Iteration 17 (voice notes) UI setup: fresh ticket + one local TEST conversation created via simulate
import json, os, re, subprocess, uuid
import requests
from dotenv import load_dotenv
load_dotenv("/app/frontend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
out = subprocess.run(["python", "/app/scripts/seed_test_session.py"], cwd="/app/backend", capture_output=True, text=True).stdout
toks = re.findall(r"TOKEN=(\S+)", out); tickets = re.findall(r"TICKET=(\S+)", out)
s = requests.Session(); s.headers["Authorization"] = f"Bearer {toks[0]}"
phone = "55119" + str(uuid.uuid4().int)[:8]
cid = s.post(f"{API}/conversations/simulate", json={"customer_name": "TEST_Voice17", "customer_phone": phone, "text": "TEST_Voice17 oi"}).json()["conversation_id"]
json.dump({"ticket": tickets[0], "token": toks[0], "cid": cid}, open("/tmp/iter17.json", "w"))
print(json.dumps({"cid": cid, "ticket": tickets[0]}))
