import os
import re
import uuid
from contextvars import ContextVar
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv(Path(__file__).parent / ".env")

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
raw_db = client[os.environ["DB_NAME"]]

DEFAULT_COMPANY = "company_1"
# set per request by approved_user; None in background jobs (they work across companies)
CURRENT_COMPANY: ContextVar[str | None] = ContextVar("current_company", default=None)
CURRENT_USER_NAME: ContextVar[str] = ContextVar("current_user_name", default="Equipe")
# platform-wide collections, never limited to a company
GLOBAL = {"companies", "reseller_invoices", "mp_events", "installs", "install_codes", "releases", "release_notes", "sessions", "login_attempts", "events", "upload_chunks", "cron_runs"}
# documents with fixed ids ("global", "gestao"...): other companies get "<company>:<id>"
KEYED = {"settings", "counters", "wa_connection", "wa_lease", "lb_wallet", "lb_settings", "lb_admin"}  # wa_*: one number per company


class _Scoped:
    """A collection that limits every read/write of a request to the user's company (Empresa 1 also owns untagged documents)."""

    def __init__(self, col):
        self._c, self._keyed = col, col.name in KEYED

    def __getattr__(self, n):
        return getattr(self._c, n)

    def _f(self, f):
        cid = CURRENT_COMPANY.get()
        if not cid:
            return f
        f = dict(f) if isinstance(f, dict) else ({} if f is None else {"_id": f})
        if self._keyed and cid != DEFAULT_COMPANY and isinstance(f.get("_id"), str):
            f["_id"] = f"{cid}:{f['_id']}"
        f["company_id"] = {"$in": [DEFAULT_COMPANY, None]} if cid == DEFAULT_COMPANY else cid
        return f

    def _d(self, d):
        cid = CURRENT_COMPANY.get()
        if cid:  # in place: callers read doc["_id"] after insert
            d["company_id"] = cid
            if self._keyed and cid != DEFAULT_COMPANY and isinstance(d.get("_id"), str) and not d["_id"].startswith(cid + ":"):
                d["_id"] = f"{cid}:{d['_id']}"
        return d

    def _u(self, u, upsert):
        cid = CURRENT_COMPANY.get()
        if not (cid and upsert and isinstance(u, dict)):
            return u
        u = dict(u)
        for op in ("$set", "$setOnInsert"):
            if isinstance(u.get(op), dict):
                u[op] = {k: v for k, v in u[op].items() if k != "company_id"}
        u["$setOnInsert"] = {**(u.get("$setOnInsert") or {}), "company_id": cid}
        return u

    def find(self, filter=None, *a, **kw):
        return self._c.find(self._f(filter), *a, **kw)

    def find_one(self, filter=None, *a, **kw):
        return self._c.find_one(self._f(filter), *a, **kw)

    def count_documents(self, filter, *a, **kw):
        return self._c.count_documents(self._f(filter), *a, **kw)

    def distinct(self, key, filter=None, *a, **kw):
        return self._c.distinct(key, self._f(filter), *a, **kw)

    def aggregate(self, pipeline, *a, **kw):
        if CURRENT_COMPANY.get():
            pipeline = [{"$match": self._f({})}, *pipeline]
        return self._c.aggregate(pipeline, *a, **kw)

    def update_one(self, filter, update, upsert=False, **kw):
        return self._c.update_one(self._f(filter), self._u(update, upsert), upsert=upsert, **kw)

    def update_many(self, filter, update, upsert=False, **kw):
        return self._c.update_many(self._f(filter), self._u(update, upsert), upsert=upsert, **kw)

    def replace_one(self, filter, replacement, upsert=False, **kw):
        return self._c.replace_one(self._f(filter), self._d(replacement), upsert=upsert, **kw)

    def find_one_and_update(self, filter, update, *a, upsert=False, **kw):
        return self._c.find_one_and_update(self._f(filter), self._u(update, upsert), *a, upsert=upsert, **kw)

    def find_one_and_replace(self, filter, replacement, *a, **kw):
        return self._c.find_one_and_replace(self._f(filter), self._d(replacement), *a, **kw)

    def find_one_and_delete(self, filter, *a, **kw):
        return self._c.find_one_and_delete(self._f(filter), *a, **kw)

    def delete_one(self, filter, *a, **kw):
        return self._c.delete_one(self._f(filter), *a, **kw)

    def delete_many(self, filter, *a, **kw):
        return self._c.delete_many(self._f(filter), *a, **kw)

    def insert_one(self, doc, *a, **kw):
        return self._c.insert_one(self._d(doc), *a, **kw)

    def insert_many(self, docs, *a, **kw):
        return self._c.insert_many([self._d(d) for d in docs], *a, **kw)

    def bulk_write(self, ops, *a, **kw):
        if CURRENT_COMPANY.get():
            for op in ops:
                if hasattr(op, "_filter"):
                    op._filter = self._f(op._filter)
                if type(op).__name__ in ("InsertOne", "ReplaceOne"):
                    self._d(op._doc)
                elif hasattr(op, "_doc"):
                    op._doc = self._u(op._doc, getattr(op, "_upsert", False))
        return self._c.bulk_write(ops, *a, **kw)


class _ScopedDB:
    def __init__(self, d):
        self._d = d

    def __getattr__(self, n):
        return self[n]

    def __getitem__(self, n):
        return self._d[n] if n in GLOBAL else _Scoped(self._d[n])

    def list_collection_names(self, *a, **kw):
        return self._d.list_collection_names(*a, **kw)


db = _ScopedDB(raw_db)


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
