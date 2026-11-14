# Iteration 32 UI seed: phone-named contact + chat without phone (bug repro), normal contact chat with gallery media, contact w/o chat
import io, json, os, random, sys
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": f"Bearer {dotenv_values('/tmp/qa_tokens.env')['ADMIN_TOKEN']}"}
STATE = "/tmp/iter32_seed.json"

if sys.argv[1:] == ["cleanup"]:
    st = json.load(open(STATE))
    for cid in st["convs"]:
        mdb.messages.delete_many({"conversation_id": cid}); mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    for k in st["phone_keys"]:  # chats created by "Chamar no chat"
        for c in mdb.conversations.find({"phone_key": k}):
            mdb.messages.delete_many({"conversation_id": c["_id"]}); mdb.conversations.delete_one({"_id": c["_id"]})
    for c in st["contacts"]:
        mdb.contacts.delete_one({"_id": c})
    # any contacts created in UI with TEST_I32 names
    mdb.contacts.delete_many({"name": {"$regex": "^TEST_I32UI"}, "_id": {"$nin": []}, "phone_key": {"$in": st["phone_keys"]}})
    print("cleaned", mdb.contacts.count_documents({"phone_key": {"$in": st["phone_keys"]}}))
    sys.exit()

r4 = lambda: random.randint(1000, 9999)
p1, p2, p3 = (f"+55 11 9{r4()}-{r4()}" for _ in range(3))
cA = requests.post(f"{API}/contacts", headers=H, json={"name": p1, "phone": p1}).json()
cB = requests.post(f"{API}/contacts", headers=H, json={"name": p2, "phone": p2, "client_type": "IPTV + P2P", "points": 2}).json()
cC = requests.post(f"{API}/contacts", headers=H, json={"name": "TEST_I32UI SemChat", "phone": p3}).json()
X = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST_bug", "customer_name": p1, "customer_phone": f"+55 21 9{r4()}-{r4()}"}).json()["conversation_id"]
mdb.conversations.update_one({"_id": X}, {"$set": {"customer_phone": "", "phone_key": None}})
Y = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST_normal", "customer_name": p2, "customer_phone": p2}).json()["conversation_id"]
b = io.BytesIO(); Image.new("RGB", (400, 300), "orange").save(b, "PNG")
img = requests.post(f"{API}/conversations/{Y}/attachments", headers=H, files={"file": ("foto.png", b.getvalue(), "image/png")}).json()
pb = io.BytesIO(); Image.new("RGB", (300, 400), "white").save(pb, "PDF")
pdf = requests.post(f"{API}/conversations/{Y}/attachments", headers=H, files={"file": ("doc.pdf", pb.getvalue(), "application/pdf")}).json()
txt = requests.post(f"{API}/conversations/{Y}/attachments", headers=H, files={"file": ("notas.txt", b"ola", "text/plain")}).json()
st = {"convs": [X, Y], "contacts": [cA["id"], cB["id"], cC["id"]], "phone_keys": [cA["phone_key"], cB["phone_key"], cC["phone_key"]],
      "X": X, "Y": Y, "A": cA["id"], "B": cB["id"], "C": cC["id"], "p1": p1, "p2": p2, "p3": p3,
      "IMG": img["id"], "PDF": pdf["id"], "TXT": txt["id"]}
json.dump(st, open(STATE, "w"))
print(json.dumps(st))
