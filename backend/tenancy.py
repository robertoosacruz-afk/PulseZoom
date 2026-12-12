"""Multi-empresa (Fase 2). Every data document carries `company_id`; the original shop is DEFAULT_COMPANY."""
import logging
from contextvars import ContextVar

from core import db, now_iso

log = logging.getLogger("tenancy")
DEFAULT_COMPANY = "company_1"
# set per request by approved_user; None in background jobs (they work across companies)
CURRENT_COMPANY: ContextVar[str | None] = ContextVar("current_company", default=None)
# collections that are global to the platform, never per company
GLOBAL = {"companies", "mp_events", "installs", "install_codes", "releases", "wa_lease", "wa_connection", "wa_outbox", "wa_commands"}


def company_of(user: dict | None = None) -> str:
    return (user or {}).get("company_id") or CURRENT_COMPANY.get() or DEFAULT_COMPANY


def scoped(q: dict) -> dict:
    """Adds the request's company to a query (no-op in background jobs)."""
    cid = CURRENT_COMPANY.get()
    if not cid:
        return q
    # Empresa 1 also sees untagged documents (written before tagging or by a path that doesn't tag yet)
    return {**q, "company_id": {"$in": [DEFAULT_COMPANY, None]} if cid == DEFAULT_COMPANY else cid}


def visible(doc: dict | None) -> bool:
    cid = CURRENT_COMPANY.get()
    return bool(doc) and (not cid or doc.get("company_id", DEFAULT_COMPANY) == cid)


async def migrate_to_company_1() -> None:
    """Idempotent: the existing shop becomes "Empresa 1" and every untagged document joins it. Nothing is removed."""
    brand = await db.settings.find_one({"_id": "brand"}) or {}
    await db.companies.update_one({"_id": DEFAULT_COMPANY}, {"$setOnInsert": {
        "company": brand.get("name") or "Empresa 1", "status": "owner", "created_at": now_iso()}}, upsert=True)
    for name in await db.list_collection_names():
        if name in GLOBAL or name.startswith("system."):
            continue
        res = await db[name].update_many({"company_id": {"$exists": False}}, {"$set": {"company_id": DEFAULT_COMPANY}})
        if res.modified_count:
            log.info("tenancy: %s documents of %s joined %s", res.modified_count, name, DEFAULT_COMPANY)
