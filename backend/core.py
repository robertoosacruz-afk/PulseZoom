import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv(Path(__file__).parent / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


def phone_key(raw: str | None) -> str | None:
    """Canonical phone for matching: digits, BR country code added, BR mobile 9th digit removed."""
    digits = re.sub(r"\D", "", raw or "").lstrip("0")
    if len(digits) < 8:
        return None
    if len(digits) in (10, 11):
        digits = "55" + digits
    if digits.startswith("55") and len(digits) == 13 and digits[4] == "9":
        digits = digits[:4] + digits[5:]
    return digits


async def retire_conversation(conv_id: str, into: str) -> None:
    """Soft-delete a conversation folded into another: kept for history, hidden from lists and JID/phone lookups."""
    await db.conversations.update_one({"_id": conv_id}, {"$set": {
        "merged_into": into, "merged_at": now_iso(), "customer_jid": None, "phone_key": None, "status": "resolved", "assigned_to": None, "unread": 0}})
