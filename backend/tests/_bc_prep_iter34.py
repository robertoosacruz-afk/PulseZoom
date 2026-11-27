# Iteration 34: prep|restore broadcast UI test (paired sim + due billing on the TEST UI conv); restore puts wa_connection back exactly
import json, os, pickle, random, sys
from datetime import date, timedelta
import requests
from dotenv import dotenv_values, load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": f"Bearer {dotenv_values('/tmp/qa_tokens.env')['ADMIN_TOKEN']}"}
cid = json.load(open("/tmp/iter34_seed.json"))["cid"]
SAVE = "/tmp/iter34_wa_ui.pkl"
if sys.argv[1] == "prep":
    pickle.dump(db.wa_connection.find_one({"_id": "singleton"}), open(SAVE, "wb"))
    db.conversations.update_one({"_id": cid}, {"$set": {"customer_jid": f"55219{random.randint(10**7, 10**8 - 1)}@s.whatsapp.net"}})
    print(requests.put(f"{API}/conversations/{cid}/billing", headers=H, json={"due_date": (date.today() + timedelta(days=2)).isoformat()}).status_code)
    db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}})
else:
    orig = pickle.load(open(SAVE, "rb"))
    db.wa_connection.replace_one({"_id": "singleton"}, orig)
    bcs = [b["_id"] for b in db.broadcasts.find({"banner_title": {"$regex": "^TEST_I34UI"}})]
    for bid in bcs:
        for j in db.wa_outbox.find({"broadcast_id": bid}):
            print("job msg", j.get("message_id"), "attachment", (db.messages.find_one({"_id": j.get("message_id")}) or {}).get("attachment", {}).get("file_id"))
            db.messages.delete_one({"_id": j.get("message_id")})
        db.wa_outbox.delete_many({"broadcast_id": bid})
        db.broadcasts.delete_one({"_id": bid})
    db.wa_outbox.delete_many({"conversation_id": cid})
    print("restored", db.wa_connection.find_one({"_id": "singleton"}) == orig, "broadcasts", bcs)
