# Iteration 47 UI helper: `prep` adds credits + registers a waiting code; `clean CODE...` deletes test devices by code and restores credits.
import json
import os
import sys

import requests

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api/launcher"
H = {"Authorization": f"Bearer {os.environ['ADMIN_TOKEN']}"}
STATE = "/tmp/iter47_state.json"
cmd = sys.argv[1]
if cmd == "prep":
    bal = requests.get(f"{BASE}/me", headers=H).json()["balance"]
    json.dump({"bal0": bal}, open(STATE, "w"))
    print(requests.post(f"{BASE}/credits", headers=H, json={"plan": "annual", "qty": 1}).status_code)
    for c in sys.argv[2:]:
        print(c, requests.get(f"{BASE}/company_1/device/{c}").json()["status"])
    print("admin", {k: v for k, v in requests.get(f"{BASE}/admin", headers=H).json().items() if k in ("trial_enabled", "trial_hours", "limits")})
elif cmd == "clean":
    for c in sys.argv[2:]:
        for d in requests.get(f"{BASE}/devices", headers=H, params={"q": c}).json()["items"]:
            if d["code"] == c:
                print("del", c, d.get("trial"), d.get("name"), d.get("layout_id"), requests.delete(f"{BASE}/devices/{d['id']}", headers=H).status_code)
    st = json.load(open(STATE))
    bal = requests.get(f"{BASE}/me", headers=H).json()["balance"]
    diff = st["bal0"]["annual"] - bal["annual"]
    if diff:
        print("credit fix", diff, requests.post(f"{BASE}/credits", headers=H, json={"plan": "annual", "qty": diff}).status_code)
    print("admin", {k: v for k, v in requests.get(f"{BASE}/admin", headers=H).json().items() if k in ("trial_enabled", "trial_hours")})
