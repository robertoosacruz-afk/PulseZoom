# Iteration 31 UI seed helper: creates a TEST_ conversation with image, wav audio, edited + customer-deleted incoming messages
import io, math, os, random, struct, sys, wave
from pathlib import Path
import requests
from dotenv import dotenv_values, load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": f"Bearer {dotenv_values('/tmp/qa_tokens.env')['ADMIN_TOKEN']}"}

if sys.argv[1:] and sys.argv[1] == "cleanup":
    for cid in sys.argv[2:]:
        pk = (mdb.conversations.find_one({"_id": cid}) or {}).get("phone_key")
        mdb.messages.delete_many({"conversation_id": cid}); mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
        if pk:
            mdb.contacts.delete_one({"phone_key": pk, "name": {"$regex": "^TEST_"}})
    sys.exit()

phone = f"+55 21 9{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
r = requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST_cliente_apagou", "customer_name": "TEST_UI31", "customer_phone": phone})
cid = r.json()["conversation_id"]
requests.post(f"{API}/conversations/simulate", headers=H, json={"text": "TEST_cliente_editou", "customer_name": "TEST_UI31", "customer_phone": phone})
b = io.BytesIO(); Image.new("RGB", (300, 200), "orange").save(b, "PNG")
img = requests.post(f"{API}/conversations/{cid}/attachments", headers=H, files={"file": ("foto.png", b.getvalue(), "image/png")}, data={"caption": "TEST_foto"}).json()
w = io.BytesIO()
with wave.open(w, "wb") as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(8000)
    f.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(i / 10))) for i in range(8000 * 30)))
aud = requests.post(f"{API}/conversations/{cid}/attachments", headers=H, files={"file": ("som.wav", w.getvalue(), "audio/wav")}, data={"caption": ""}).json()
txt = requests.post(f"{API}/conversations/{cid}/messages", headers=H, json={"text": "TEST_texto_meu"}).json()
dele = edi = None
for m in mdb.messages.find({"conversation_id": cid, "author": "customer"}):
    if m["text"] == "TEST_cliente_apagou":
        mdb.messages.update_one({"_id": m["_id"]}, {"$set": {"customer_deleted": True}}); dele = m["_id"]
    else:
        mdb.messages.update_one({"_id": m["_id"]}, {"$set": {"edited": True, "text": "TEST_cliente_editou_v2"}}); edi = m["_id"]
print(f"CID={cid}\nIMG={img['id']}\nIMG_FILE={img['attachment']['file_id']}\nAUD={aud['id']}\nAUD_KIND={aud['attachment']['kind']}\nTXT={txt['id']}\nDEL={dele}\nEDI={edi}")
