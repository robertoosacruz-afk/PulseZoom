# Iteration 31 UI seed: TEST_ broadcast doc + wa_outbox jobs (queued/sent) for BroadcastProgress; `cleanup <bid>` removes
import os, sys, uuid
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
if sys.argv[1:] and sys.argv[1] == "cleanup":
    for bid in sys.argv[2:]:
        mdb.wa_outbox.delete_many({"broadcast_id": bid}); mdb.broadcasts.delete_one({"_id": bid})
    sys.exit()
bid = "TEST_bc_" + uuid.uuid4().hex[:8]
now = datetime.now(timezone.utc)
banner = mdb.banners.find_one({}) or {"_id": "TEST_banner", "title": "TEST_banner"}
mdb.broadcasts.insert_one({"_id": bid, "banner_id": "TEST_nobanner_" + bid, "banner_title": "TEST_Envio_UI31", "total": 4, "caption": "",
                           "status": "running", "created_by_name": "QA", "created_at": now.isoformat()})
for i, st in enumerate(["sent", "queued", "queued", "queued"]):
    mdb.wa_outbox.insert_one({"_id": f"{bid}_{i}", "broadcast_id": bid, "status": st, "message_id": f"TEST_msg_{bid}_{i}",
                              "conversation_id": "TEST_conv_" + bid, "created_at": (now + timedelta(days=1, seconds=i)).isoformat()})
print(f"BID={bid}")
