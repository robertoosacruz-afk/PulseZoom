import asyncio, os, sys
from motor.motor_asyncio import AsyncIOMotorClient
from datetime import datetime, timezone
sys.path.insert(0, "/app/backend")
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
async def main():
    c = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = c[os.environ["DB_NAME"]]
    now = datetime.now(timezone.utc).isoformat()
    await db.users.update_one({"_id":"test-user"}, {"$set":{"email":"qa@zapflow.test","name":"QA Tester","presence":"online","updated_at":now},"$setOnInsert":{"created_at":now}}, upsert=True)
    await db.sessions.replace_one({"token":"test-token"}, {"token":"test-token","user_id":"test-user","created_at":now}, upsert=True)
    print("seeded test session")
asyncio.run(main())
