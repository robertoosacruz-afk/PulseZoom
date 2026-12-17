"""Integração com painéis IPTV (Sigma, Warez, Uniplay, FastPlay): saldo, renovar ao dar baixa, bloquear quem venceu."""
import logging
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import db, new_id, now_iso
from panels_sigma import FastPlay, PanelError, Sigma, SigmaApi, Warez

log = logging.getLogger("panels")
KINDS = {"sigma": "Sigma", "warez": "Warez", "uniplay": "Uniplay", "fastplay": "FastPlay"}
LIVE = {"sigma", "fastplay", "warez"}  # panels with an automatic connection today
SECRET = ("password", "secret", "session", "proxy")


class IntegrationIn(BaseModel):
    kind: Literal["sigma", "warez", "uniplay", "fastplay"]
    name: str = Field(min_length=1, max_length=80)
    url: str = Field("", max_length=300)
    username: str = Field("", max_length=120)
    password: str = Field("", max_length=200)  # empty on edit = keep the saved one
    token: str = Field("", max_length=500)
    secret: str = Field("", max_length=500)
    proxy: str = Field("", max_length=300)  # optional http://user:pass@host:port when the panel blocks data-center IPs
    block_late: bool = False


class ToggleIn(BaseModel):
    on: bool


class ClientPanelIn(BaseModel):
    integration_id: Optional[str] = None  # None = unlink
    username: str = Field("", max_length=120)


def _out(d: dict) -> dict:
    o = {k: v for k, v in d.items() if k not in SECRET and k != "_id" and k != "token"}
    return {**o, "id": d["_id"], "enabled": d.get("enabled", True), "kind_label": KINDS[d["kind"]], "live": d["kind"] in LIVE,
            "has_password": bool(d.get("password")), "has_secret": bool(d.get("secret")), "has_proxy": bool(d.get("proxy")), "token_hint": ("…" + d["token"][-4:]) if d.get("token") else ""}


def _client(d: dict):
    if d["kind"] not in LIVE:
        raise PanelError(f"A conexão automática com o painel {KINDS[d['kind']]} ainda não está disponível")
    if d["kind"] == "warez":
        return Warez(d.get("token", ""))
    if d["kind"] == "fastplay":
        return FastPlay(d.get("token", ""), d.get("secret", ""))
    return Sigma(d.get("url", ""), d.get("username", ""), d.get("password", ""), d.get("session"), d.get("proxy"))


def _sigma_for(d: dict, action: str):
    """Sigma with Reseller API token: token for saldo/renovar; block/unblock need the panel login (if filled)."""
    if d.get("token") and (action in ("check", "renew") or not d.get("password")):
        return SigmaApi(d.get("url", ""), d["token"])
    return _client(d)


async def _run(integ: dict, fn, action: str = ""):
    """Runs an action on the panel and keeps its login session for next time."""
    c = _sigma_for(integ, action) if integ["kind"] == "sigma" else _client(integ)
    try:
        return await fn(c)
    finally:
        if isinstance(c, Sigma) and c.token and c.token != integ.get("session"):
            await db.panel_integrations.update_one({"_id": integ["_id"]}, {"$set": {"session": c.token}})


async def check(integ: dict) -> dict:
    try:
        credits = await _run(integ, lambda c: c.credits(), "check")
        st = {"ok": True, "credits": credits, "at": now_iso(), "error": ""}
    except PanelError as e:
        st = {"ok": False, "credits": None, "at": now_iso(), "error": str(e)}
    await db.panel_integrations.update_one({"_id": integ["_id"]}, {"$set": {"status": st}})
    return st


async def _log(cid: str, action: str, ok: bool, msg: str) -> None:
    from gestao import log_history
    await db.gestao_clients.update_one({"_id": cid}, {"$set": {"panel.last": {"action": action, "ok": ok, "msg": msg, "at": now_iso()}}})
    await log_history(cid, "Integração", f"Painel: {action}", [{"field": "Resultado", "old": "", "new": msg}])


async def client_action(c: dict, action: str) -> str:
    """renew | block | unblock (unblock also keeps the client free while overdue, until the next payment)."""
    link = c.get("panel") or {}
    integ = link.get("integration_id") and await db.panel_integrations.find_one({"_id": link["integration_id"]})
    if not integ or not link.get("username"):
        raise PanelError("Cliente sem usuário de painel ligado")
    if integ.get("enabled") is False:
        raise PanelError(f"A integração {integ['name']} está desativada")
    user = link["username"]
    label = {"renew": "Renovar", "block": "Bloquear", "unblock": "Desbloquear"}[action]
    try:
        if action == "renew":
            months = max(1, round((((c.get("plan") or {}).get("period_days")) or 30) / 30))
            res = await _run(integ, lambda p: p.renew(user) if isinstance(p, (Sigma, SigmaApi)) else p.renew(user, months), "renew")
            exp = (res or {}).get("expires_at") or (res or {}).get("expires_at_tz") or ""
            msg = f"Renovado no {integ['name']}" + (f" até {exp[:10].split('-')[2]}/{exp[5:7]}/{exp[:4]}" if len(exp) >= 10 and exp[4] == "-" else "")
        else:
            changed = await _run(integ, lambda p: p.set_active(user, action == "unblock"), action)
            msg = f"{'Desbloqueado' if action == 'unblock' else 'Bloqueado'} no {integ['name']}" + ("" if changed else " (já estava assim)")
        patch = {"block": {"panel.blocked_by_us": True}, "unblock": {"panel.blocked_by_us": False, "panel.keep_unlocked": True},
                 "renew": {}}[action]
        if patch:
            await db.gestao_clients.update_one({"_id": c["_id"]}, {"$set": patch})
        await _log(c["_id"], label, True, msg)
        return msg
    except PanelError as e:
        await _log(c["_id"], label, False, str(e))
        raise


async def on_paid(cid: str) -> None:
    """Baixa na mensalidade: renova no painel e libera quem tinha sido bloqueado por atraso."""
    c = await db.gestao_clients.find_one({"_id": cid})
    link = (c or {}).get("panel") or {}
    integ = link.get("integration_id") and await db.panel_integrations.find_one({"_id": link["integration_id"]}, {"enabled": 1})
    if not integ or integ.get("enabled") is False:
        return
    for action in (["unblock"] if link.get("blocked_by_us") else []) + ["renew"]:
        try:
            await client_action(c, action)
        except PanelError:
            pass
        except Exception:
            log.exception("panel %s %s", action, cid)
    await db.gestao_clients.update_one({"_id": cid}, {"$set": {"panel.keep_unlocked": False}})


async def block_overdue() -> int:
    """Cron: bloqueia no painel quem tem mensalidade vencida (a não ser que tenha sido liberado mesmo vencido)."""
    from gestao import today
    ids = [i["_id"] async for i in db.panel_integrations.find({"block_late": True, "enabled": {"$ne": False}, "kind": {"$in": list(LIVE)}}, {"_id": 1, "kind": 1, "password": 1})
           if i["kind"] != "sigma" or i.get("password")]  # Sigma só bloqueia com usuário e senha do painel
    if not ids:
        return 0
    late = {r["plan_client_id"] async for r in db.gestao_receivables.find(
        {"status": "open", "plan_client_id": {"$ne": None}, "due_date": {"$lt": today()}}, {"plan_client_id": 1})}
    n = 0
    async for c in db.gestao_clients.find({"_id": {"$in": list(late)}, "status": {"$ne": "cancelled"}, "panel.integration_id": {"$in": ids},
                                           "panel.blocked_by_us": {"$ne": True}, "panel.keep_unlocked": {"$ne": True}}):
        try:
            await client_action(c, "block")
            n += 1
        except PanelError:
            pass
    return n


def router(approved_user) -> APIRouter:
    r = APIRouter(dependencies=[Depends(approved_user)])

    async def get(iid: str) -> dict:
        d = await db.panel_integrations.find_one({"_id": iid})
        if not d:
            raise HTTPException(404, "Integração não encontrada")
        return d

    def _validate(b: IntegrationIn) -> None:
        need = {"sigma": ("url",), "uniplay": ("url", "username"), "warez": ("token",), "fastplay": ("token",)}[b.kind]
        if any(not getattr(b, f).strip() for f in need):
            raise HTTPException(400, "Preencha todos os campos da integração")
        if b.url and not b.url.strip().startswith(("http://", "https://")):
            raise HTTPException(400, "A URL do painel precisa começar com https://")
        if b.proxy and not b.proxy.strip().startswith(("http://", "https://")):
            raise HTTPException(400, "O proxy precisa estar no formato http://usuario:senha@host:porta")

    @r.get("/integrations")
    async def list_integrations():
        docs = await db.panel_integrations.find({}).sort("created_at", 1).to_list(200)
        linked = {}
        async for g in db.gestao_clients.aggregate([{"$match": {"panel.integration_id": {"$in": [d["_id"] for d in docs]}}},
                                                    {"$group": {"_id": "$panel.integration_id", "n": {"$sum": 1}}}]):
            linked[g["_id"]] = g["n"]
        return {"kinds": KINDS, "live": sorted(LIVE), "items": [{**_out(d), "clients": linked.get(d["_id"], 0)} for d in docs]}

    @r.post("/integrations")
    async def create_integration(body: IntegrationIn):
        _validate(body)
        if body.kind == "uniplay" and not body.password:
            raise HTTPException(400, "Informe a senha do painel")
        if body.kind == "sigma" and not body.token and not (body.username and body.password):
            raise HTTPException(400, "Informe o Token da API Sigma (ou usuário e senha do painel)")
        if body.kind == "fastplay" and not body.secret:
            raise HTTPException(400, "Informe o Secret do painel")
        d = {"_id": new_id(), **body.model_dump(), "url": body.url.strip().rstrip("/"), "created_at": now_iso()}
        await db.panel_integrations.insert_one(d)
        if body.kind in LIVE:
            await check(d)
        return _out(await get(d["_id"]))

    @r.put("/integrations/{iid}")
    async def update_integration(iid: str, body: IntegrationIn):
        old = await get(iid)
        _validate(body)
        patch = {**body.model_dump(exclude={"kind"}), "url": body.url.strip().rstrip("/")}
        for k in ("password", "secret", "token", "proxy"):
            if not patch[k]:
                patch.pop(k)  # blank = keep the saved value
        changed_login = any(patch.get(k, old.get(k)) != old.get(k) for k in ("url", "username", "password", "proxy", "token", "secret"))
        await db.panel_integrations.update_one({"_id": iid}, {"$set": patch, **({"$unset": {"session": ""}} if changed_login else {})})
        d = await get(iid)
        if d["kind"] in LIVE and changed_login:
            await check(d)
        return _out(await get(iid))

    @r.delete("/integrations/{iid}")
    async def delete_integration(iid: str):
        await get(iid)
        await db.gestao_clients.update_many({"panel.integration_id": iid}, {"$unset": {"panel": ""}})
        await db.panel_integrations.delete_one({"_id": iid})
        return {"ok": True}

    @r.put("/integrations/{iid}/enabled")
    async def toggle_integration(iid: str, body: ToggleIn):
        await get(iid)
        await db.panel_integrations.update_one({"_id": iid}, {"$set": {"enabled": body.on}})
        return {"ok": True, "enabled": body.on}

    @r.post("/integrations/{iid}/check")
    async def check_integration(iid: str):
        d = await get(iid)
        if d["kind"] not in LIVE:
            raise HTTPException(400, f"A conexão automática com o painel {KINDS[d['kind']]} ainda não está disponível")
        return await check(d)

    @r.put("/gestao/clients/{cid}/panel")
    async def link_client(cid: str, body: ClientPanelIn):
        if not await db.gestao_clients.find_one({"_id": cid}, {"_id": 1}):
            raise HTTPException(404, "Cliente não encontrado")
        if not body.integration_id:
            await db.gestao_clients.update_one({"_id": cid}, {"$unset": {"panel": ""}})
            return {"ok": True}
        await get(body.integration_id)
        if not body.username.strip():
            raise HTTPException(400, "Informe o usuário do cliente no painel")
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {"panel.integration_id": body.integration_id, "panel.username": body.username.strip()}})
        return {"ok": True}

    @r.post("/gestao/clients/{cid}/panel/{action}")
    async def panel_action(cid: str, action: Literal["renew", "block", "unblock"]):
        c = await db.gestao_clients.find_one({"_id": cid})
        if not c:
            raise HTTPException(404, "Cliente não encontrado")
        try:
            return {"ok": True, "message": await client_action(c, action)}
        except PanelError as e:
            raise HTTPException(400, str(e))

    return r
