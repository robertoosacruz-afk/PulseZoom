# Iteration 33 helper: simulate WhatsApp reconnecting on wa_connection singleton and restore it exactly
import os, pickle, sys
from datetime import datetime, timezone
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
SAVE = "/tmp/wa_conn_orig.pkl"
cmd = sys.argv[1]
now = datetime.now(timezone.utc).isoformat()
if cmd == "save":
    pickle.dump(db.wa_connection.find_one({"_id": "singleton"}), open(SAVE, "wb"))
elif cmd == "connecting":
    db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True, "status": "connecting", "heartbeat_at": now}})
elif cmd == "connected":
    db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True, "status": "connected", "heartbeat_at": now}})
elif cmd == "restore":
    orig = pickle.load(open(SAVE, "rb"))
    db.wa_connection.replace_one({"_id": "singleton"}, orig)
    print("restored", db.wa_connection.find_one({"_id": "singleton"}) == orig)
