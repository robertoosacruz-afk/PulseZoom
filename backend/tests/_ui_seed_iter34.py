# Iteration 34 UI seed: one TEST conversation + test images in /tmp; 'cleanup' removes conv, its messages, banners created by title TEST_I34UI
import json, os, random, sys
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": f"Bearer {dotenv_values('/tmp/qa_tokens.env')['ADMIN_TOKEN']}"}
STATE = "/tmp/iter34_seed.json"

if sys.argv[1:] == ["cleanup"]:
    st = json.load(open(STATE))
    for cid in st["convs"]:
        c = mdb.conversations.find_one({"_id": cid}) or {}
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
        if c.get("phone_key"):
            mdb.contacts.delete_many({"phone_key": c["phone_key"], "name": {"$regex": "TEST_"}})
    for b in mdb.banners.find({"title": {"$regex": "^TEST_I34UI"}}):
        requests.delete(f"{API}/banners/{b['_id']}", headers=H)
    print("cleaned")
    sys.exit()

for i, col in enumerate(["red", "green", "blue"]):
    Image.new("RGB", (400, 300), col).save(f"/tmp/i34_{i}.png")
open("/tmp/i34_doc.pdf", "wb").write(b"%PDF-1.4\n%TEST\n")
cid = requests.post(f"{API}/conversations/simulate", headers=H, json={
    "text": "TEST_I34 oi", "customer_name": "TEST_I34UI Cliente", "customer_phone": f"+55 21 9{random.randint(1000,9999)}-{random.randint(1000,9999)}"}).json()["conversation_id"]
st = {"convs": [cid], "cid": cid}
json.dump(st, open(STATE, "w"))
print(json.dumps(st))
