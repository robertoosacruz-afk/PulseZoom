"""Preview-only QA helper: ensures Clerk test users exist, links them in Mongo and prints fresh session tokens + sign-in tickets."""
import asyncio
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/backend")
from core import db  # noqa: E402

SK = os.environ["CLERK_SECRET_KEY"]
assert SK.startswith("sk_test_"), "preview only"
USERS = [("qa-admin+clerk_test@example.com", "QA Admin", "admin"), ("qa-member+clerk_test@example.com", "QA Member", "member")]
PASSWORD = "ZapFlow-QA-2026!"


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, data=json.dumps(body).encode() if body is not None else None,
                                 method=method, headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json",
                                                         "User-Agent": "zapflow-qa"})
    return json.load(urllib.request.urlopen(req))


def clerk_user(email, name):
    found = bapi("/users?" + urllib.parse.urlencode({"email_address": email}), method="GET")
    if found:
        return found[0]
    return bapi("/users", {"email_address": [email], "password": PASSWORD, "skip_password_checks": True})


async def main():
    for email, name, role in USERS:
        u = clerk_user(email, name)
        await db.users.update_one({"clerk_id": u["id"]}, {"$set": {"email": email, "name": name, "role": role, "status": "approved",
                                                                   "env": "preview", "invited": False, "available": True},
                                                          "$setOnInsert": {"_id": u["id"], "created_at": "2026-06-01T00:00:00+00:00"}},
                                  upsert=True)
        session = bapi("/sessions", {"user_id": u["id"]})
        token = bapi(f"/sessions/{session['id']}/tokens", {"expires_in_seconds": 3600})["jwt"]
        ticket = bapi("/sign_in_tokens", {"user_id": u["id"], "expires_in_seconds": 3600})["token"]
        print(f"{role} {email}\n  TOKEN={token}\n  TICKET={ticket}")


asyncio.run(main())
