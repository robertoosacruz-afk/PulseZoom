# Iteration 5 UI setup/cleanup helper: python it5_ui_setup.py setup|cleanup <conv_id>
import os, re, sys, uuid, json
from pathlib import Path
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
TOK = re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", Path("/app/memory/test_credentials.md").read_text(), re.S).group(1).strip()
PNG = bytes.fromhex("89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6360000002000154A24F5D0000000049454E44AE426082")
s = requests.Session(); s.cookies.set("session_token", TOK)
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

if sys.argv[1] == "setup":
    name = "TEST_ui5_" + uuid.uuid4().hex[:6]
    cid = s.post(f"{API}/conversations/simulate", json={"text": "TEST_msg", "customer_name": name,
                 "customer_phone": f"+55 11 9{uuid.uuid4().int % 10**8:08d}"}).json()["conversation_id"]
    out = {"conv": cid, "name": name, "files": {}}
    for fn, data, ct in [("TEST_logo.svg", b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', "image/svg+xml"),
                         ("TEST_pic.bmp", b"BMdata", "image/bmp"), ("TEST_pic.heic", b"heic", "image/heic"),
                         ("TEST_pic.png", PNG, "image/png")]:
        a = s.post(f"{API}/conversations/{cid}/attachments", files={"file": (fn, data, ct)}).json()["attachment"]
        out["files"][fn] = {"id": a["file_id"], "kind": a["kind"]}
    print(json.dumps(out))
else:
    cid = sys.argv[2]
    fids = [m["attachment"]["file_id"] for m in mdb.messages.find({"conversation_id": cid, "attachment": {"$ne": None}})]
    mdb.files.delete_many({"_id": {"$in": fids}})
    mdb.messages.delete_many({"conversation_id": cid}); mdb.conversations.delete_one({"_id": cid})
    print("cleaned", cid, len(fids))
