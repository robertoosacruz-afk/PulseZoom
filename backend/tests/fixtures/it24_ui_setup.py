# Iteration 24 UI setup: one TEST_ conv with a customer message to reply/forward. Usage: setup | cleanup <cid> [<cid>...]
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
        "text": "TEST_cliente pergunta original", "customer_name": "TEST_UI24 Src",
        "customer_phone": f"+55 31 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"})
    cid = r.json()["conversation_id"]
    for i in range(12):
        requests.post(f"{API}/conversations/simulate", headers=H, json={"text": f"TEST_filler {i}", "conversation_id": cid})
    print(cid)
else:
    for cid in sys.argv[2:]:
        conv = mdb.conversations.find_one({"_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
        if conv and conv.get("phone_key"):
            mdb.contacts.delete_one({"phone_key": conv["phone_key"], "name": {"$regex": "^TEST_"}})
    print("cleaned", sys.argv[2:])
