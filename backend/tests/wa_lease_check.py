# Iteration 11: manual check of the single-owner WhatsApp lease (simulates a 2nd replica). Run: python tests/wa_lease_check.py
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOKEN = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", Path("/app/memory/test_credentials.md").read_text(), re.S).group(1).strip()
LOG = "/var/log/supervisor/backend.err.log"
s = requests.Session()
s.cookies.set("session_token", TOKEN)
results = []


def check(name, ok, extra=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name, extra)


def log_lines():
    return Path(LOG).read_text(errors="ignore").splitlines()


def wait_log(start, needle, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        new = log_lines()[start:]
        if any(needle in l for l in new):
            return True
        time.sleep(1)
    return False


now = lambda: datetime.now(timezone.utc)
lease0 = mdb.wa_lease.find_one({"_id": "owner"})
print("initial lease", lease0)
our_pod = lease0["pod"]
assert mdb.wa_connection.find_one({"_id": "singleton"})["paired"] is False, "refusing: paired"

# 1) foreign replica steals the lease
n = len(log_lines())
mdb.wa_lease.replace_one({"_id": "owner"}, {"_id": "owner", "pod": "other-pod", "expires_at": (now() + timedelta(minutes=5)).isoformat()})
check("logs lost ownership", wait_log(n, "lost WhatsApp ownership", 25))
check("lease not overwritten by us", mdb.wa_lease.find_one({"_id": "owner"})["pod"] == "other-pod")

# 2) command queued while not owner stays queued; wa_connection untouched by the bridge
r = s.post(f"{API}/whatsapp/start")
check("start api 200", r.status_code == 200, r.text)
conn_after_api = mdb.wa_connection.find_one({"_id": "singleton"})
time.sleep(25)
q = list(mdb.wa_commands.find({"status": "queued"}))
check("command stays queued while not owner", len(q) == 1 and q[0]["cmd"] == "start", str(q))
conn_later = mdb.wa_connection.find_one({"_id": "singleton"})
check("wa_connection not overwritten", conn_later == conn_after_api, f"{conn_after_api.get('updated_at')} vs {conn_later.get('updated_at')}")
check("lease still other-pod", mdb.wa_lease.find_one({"_id": "owner"})["pod"] == "other-pod")
status = s.get(f"{API}/whatsapp/connection").json()["status"]
print("api status while foreign owner:", status)

# 3) foreign lease expires -> we take over and run queued command
n = len(log_lines())
mdb.wa_lease.update_one({"_id": "owner"}, {"$set": {"expires_at": (now() - timedelta(seconds=5)).isoformat()}})
check("logs now owns", wait_log(n, "now owns the WhatsApp connection", 25))
lease = mdb.wa_lease.find_one({"_id": "owner"})
check("lease re-acquired by our pod", lease["pod"] == our_pod, str(lease))
time.sleep(3)
cmd = mdb.wa_commands.find_one({"_id": q[0]["_id"]}) if q else None
check("queued command executed by owner", bool(cmd) and cmd["status"] == "done" and cmd.get("pod") == our_pod, str(cmd))
time.sleep(5)
c = mdb.wa_connection.find_one({"_id": "singleton"})
print("wa_connection after start:", c.get("status"), "paired", c.get("paired"))

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
