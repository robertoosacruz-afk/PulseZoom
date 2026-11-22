# Iteration 33 seed: broadcast report (broadcast + wa_outbox jobs + messages), multi-day chat for day separators
import json, os, random, sys
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import requests
from dotenv import dotenv_values, load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
H = {"Authorization": f"Bearer {dotenv_values('/tmp/qa_tokens.env')['ADMIN_TOKEN']}"}
STATE = "/tmp/iter33_seed.json"

if sys.argv[1:] == ["cleanup"]:
    st = json.load(open(STATE))
    for cid in st["convs"]:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.wa_outbox.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})
    mdb.wa_outbox.delete_many({"broadcast_id": st["bid"]})
    mdb.broadcasts.delete_one({"_id": st["bid"]})
    print("cleaned", mdb.broadcasts.count_documents({"_id": st["bid"]}), mdb.conversations.count_documents({"_id": {"$in": st["convs"]}}))
    sys.exit()

r4 = lambda: random.randint(1000, 9999)
now = datetime.now(timezone.utc)
# job spec: (outbox status, message delivery or None=no message) -> expected report status
SPEC = [("queued", "queued", "pending"), ("sending", "queued", "pending"), ("paused", "queued", "paused"),
        ("cancelled", None, "cancelled"), ("failed", "failed", "failed"), ("sent", "read", "read"),
        ("sent", "delivered", "delivered"), ("sent", "sent", "sent"), ("sent", None, "sent")]
bid = "TEST_bc_" + uuid4().hex[:10]
mdb.broadcasts.insert_one({"_id": bid, "banner_id": "TEST_banner", "banner_title": "TEST_I33 Banner Promo", "total": len(SPEC),
                           "caption": "x", "status": "done", "created_by_name": "QA", "created_at": now.isoformat()})
convs, expected = [], {}
for i, (ost, dlv, exp) in enumerate(SPEC):
    cid = requests.post(f"{API}/conversations/simulate", headers=H, json={
        "text": "TEST_I33 oi", "customer_name": f"TEST_I33 Cliente {i} {exp}", "customer_phone": f"+55 11 9{r4()}-{r4()}"}).json()["conversation_id"]
    convs.append(cid); expected[cid] = exp
    mid = "TEST_m_" + uuid4().hex[:10]
    if dlv:
        mdb.messages.insert_one({"_id": mid, "conversation_id": cid, "author": "attendant", "author_id": None, "author_name": "QA", "text": "TEST_I33 banner",
                                 "delivery": dlv, "created_at": now.isoformat()})
    mdb.wa_outbox.insert_one({"_id": "TEST_job_" + uuid4().hex[:10], "broadcast_id": bid, "conversation_id": cid, "message_id": mid,
                              "status": ost, "created_at": (now + timedelta(days=2)).isoformat()})
# multi-day chat: messages 3 days ago (x2), yesterday, today
D = requests.post(f"{API}/conversations/simulate", headers=H, json={
    "text": "TEST_I33 hoje", "customer_name": "TEST_I33 Dias", "customer_phone": f"+55 11 9{r4()}-{r4()}"}).json()["conversation_id"]
convs.append(D)
for d, txt in [(3, "TEST_I33 antigo1"), (3, "TEST_I33 antigo2"), (1, "TEST_I33 ontem")]:
    mdb.messages.insert_one({"_id": "TEST_m_" + uuid4().hex[:10], "conversation_id": D, "author": "customer", "author_id": None, "author_name": "TEST_I33 Dias", "text": txt,
                             "created_at": (now - timedelta(days=d)).isoformat()})
st = {"bid": bid, "convs": convs, "expected": expected, "D": D}
json.dump(st, open(STATE, "w"))
print(json.dumps(st))
