# Iteration 29 UI setup: chat conv, stickers (one used), banner, 2 due-audience convs. Usage: setup | cleanup (state in /tmp/it29_ui.json)
import io
import json
import os
import random
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": "Bearer " + dotenv_values("/tmp/qa_tokens.env")["ADMIN_TOKEN"]}
STATE = "/tmp/it29_ui.json"
TODAY = datetime.now(ZoneInfo("America/Sao_Paulo")).date()


def png(c):
    b = io.BytesIO()
    Image.new("RGBA", (200, 200), c).save(b, "PNG")
    return b.getvalue()


def sim(name, jid=False):
    r = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST_oi", "customer_name": name,
                      "customer_phone": f"+55 31 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"})
    cid = r.json()["conversation_id"]
    if jid:
        mdb.conversations.update_one({"_id": cid}, {"$set": {"customer_jid": f"55319{random.randint(10**7, 10**8 - 1)}@s.whatsapp.net"}})
    return cid


if sys.argv[1] == "setup":
    st = {"convs": [], "stickers": [], "banners": []}
    chat = sim("TEST_UI29 Chat")
    st["convs"].append(chat)
    r = requests.post(f"{API}/stickers", headers=H, files=[("files", (f"TEST_ui29_{i}.png", png(c), "image/png"))
                                                            for i, c in enumerate([(255, 0, 0, 255), (0, 200, 0, 255), (0, 0, 255, 255)])])
    st["stickers"] = [s["id"] for s in r.json()["added"]]
    requests.post(f"{API}/conversations/{chat}/sticker", headers=H, json={"sticker_id": st["stickers"][0]})
    b = requests.post(f"{API}/banners", headers=H, files={"file": ("TEST_ui29.png", png((200, 120, 0, 255)), "image/png")}, data={"title": "TEST_UI29 Banner"}).json()
    st["banners"].append(b["id"])
    for name, d in (("TEST_UI29 Atrasado", TODAY - timedelta(days=2)), ("TEST_UI29 Vence", TODAY + timedelta(days=3))):
        cid = sim(name, jid=True)
        st["convs"].append(cid)
        requests.put(f"{API}/conversations/{cid}/billing", headers=H, json={"due_date": d.isoformat()})
    st["chat"], st["banner"] = chat, b["id"]
    json.dump(st, open(STATE, "w"))
    print(json.dumps(st))
else:
    st = json.load(open(STATE))
    for cid in st["convs"]:
        conv = mdb.conversations.find_one({"_id": cid})
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
        if conv and conv.get("phone_key"):
            mdb.contacts.delete_one({"phone_key": conv["phone_key"], "name": {"$regex": "^TEST_"}})
    mdb.stickers.delete_many({"_id": {"$in": st["stickers"]}})
    mdb.banners.delete_many({"_id": {"$in": st["banners"]}})
    print("cleaned")
