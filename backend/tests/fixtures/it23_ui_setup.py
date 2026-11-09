# Iteration 23 UI setup: one TEST_ conv with attendant messages in each delivery state. Usage: setup | cleanup <cid>
import os
import random
import sys

import requests
from dotenv import dotenv_values, load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": "Bearer " + dotenv_values("/tmp/qa_tokens.env")["ADMIN_TOKEN"]}

if sys.argv[1] == "setup":
    r = requests.post(f"{API}/conversations/simulate", headers=H, json={
        "text": "oi, quero pagar", "customer_name": "TEST_UI23 Venc",
        "customer_phone": f"+55 31 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"})
    cid = r.json()["conversation_id"]
    for i, st in enumerate(["sent", "delivered", "read", "queued", "failed"]):
        mdb.messages.insert_one({"_id": f"TEST_m23ui_{cid}_{st}", "conversation_id": cid, "author": "attendant", "author_name": "QA Admin",
                                 "text": f"msg {st}", "delivery": st, "created_at": f"2026-11-08T23:5{i}:00+00:00"})
    print(cid)
else:
    cid = sys.argv[2]
    pk = mdb.conversations.find_one({"_id": cid})["phone_key"]
    mdb.messages.delete_many({"conversation_id": cid})
    mdb.conversations.delete_one({"_id": cid})
    print(mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}}).deleted_count)
