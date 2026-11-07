"""Creates a short-lived QA session for automated tests (preview only). Never run against production."""
import asyncio
import re
import secrets
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, "/app/backend")
from core import db  # noqa: E402

CREDS = Path("/app/memory/test_credentials.md")


async def main():
    now = datetime.now(timezone.utc)
    token = "qa-" + secrets.token_urlsafe(32)
    await db.sessions.delete_many({"user_id": "test-user"})
    await db.users.update_one(
        {"_id": "test-user"},
        {"$set": {"email": "qa@zapflow.test", "name": "QA Tester", "presence": "online", "updated_at": now.isoformat(),
                  "role": "admin", "status": "approved"},
         "$setOnInsert": {"created_at": now.isoformat()}},
        upsert=True,
    )
    await db.sessions.insert_one({"token": token, "user_id": "test-user", "created_at": now.isoformat(),
                                  "expires_at": (now + timedelta(hours=24)).isoformat()})
    text = CREDS.read_text()
    text = re.sub(r"<!--QA_TOKEN-->.*?<!--/QA_TOKEN-->", f"<!--QA_TOKEN-->{token}<!--/QA_TOKEN-->", text, flags=re.S)
    CREDS.write_text(text)
    print(token)


asyncio.run(main())
