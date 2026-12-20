"""Full edition: a self-hosted install whose code the seller switched to "Sistema completo" gets the hosted owner screens
(Versões e clientes, Empresas assinantes) and can sell installs and subscriptions itself."""
from core import db
from local_auth import local_mode

FULL = {"on": False}


def hosted_features() -> bool:
    return not local_mode() or FULL["on"]


async def load() -> None:
    FULL["on"] = bool((await db.settings.find_one({"_id": "install"}, {"full": 1}) or {}).get("full"))


async def set_full(on: bool) -> None:
    if FULL["on"] != on:
        await db.settings.update_one({"_id": "install"}, {"$set": {"full": on}}, upsert=True)
    FULL["on"] = on
