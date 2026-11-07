# Refresh the single-use Clerk ticket in /tmp/iter17b.json (keeps the same TEST conversations)
import json, re, subprocess
out = subprocess.run(["python", "/app/scripts/seed_test_session.py"], cwd="/app/backend", capture_output=True, text=True).stdout
c = json.load(open("/tmp/iter17b.json")); c["tickets"] = re.findall(r"TICKET=(\S+)", out)
json.dump(c, open("/tmp/iter17b.json", "w")); print("ok", len(c["tickets"]))
