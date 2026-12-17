"""Launcher Box: painel da tela inicial da TV Box (apps, banners, fundos, layouts), aparelhos, créditos, revendas e logs.
A TV Box consulta GET /api/launcher/{empresa}/device/{codigo} (público) e recebe a tela ou o aviso de vencido."""
import asyncio
from datetime import date, timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core import CURRENT_COMPANY, db, new_id, now_iso
from storage import open_stream, save_file

KINDS = ("app", "banner", "background")
PLAN_DAYS = {"annual": 365, "two_years": 730}


class ItemIn(BaseModel):
    kind: Literal["app", "banner", "background"]
    name: str = Field(min_length=1, max_length=80)
    file_id: Optional[str] = None  # icon / banner / background image
    link: str = Field("", max_length=500)  # app: package name or download link; banner: optional link
    order: int = 0


class LayoutIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    logo_file_id: Optional[str] = None
    background_id: Optional[str] = None
    banner_ids: list[str] = Field(default_factory=list, max_length=20)
    app_ids: list[str] = Field(default_factory=list, max_length=40)
    message: str = Field("", max_length=300)


class DeviceIn(BaseModel):
    code: str = Field(min_length=3, max_length=40)  # MAC ou código mostrado na TV Box
    name: str = Field("", max_length=80)
    layout_id: Optional[str] = None
    gestao_client_id: Optional[str] = None
    reseller_id: Optional[str] = None
    notes: str = Field("", max_length=300)


class ActivateIn(BaseModel):
    plan: Literal["annual", "two_years"]


class ResellerIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field("", max_length=30)


class CreditsIn(BaseModel):
    plan: Literal["annual", "two_years"]
    qty: int = Field(ge=-1000, le=1000)


def _norm(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def _out(d: dict) -> dict:
    return {**{k: v for k, v in d.items() if k != "_id"}, "id": d["_id"]}


async def _log(user: dict | None, action: str, detail: str, **extra) -> None:
    await db.lb_logs.insert_one({"_id": new_id(), "at": now_iso(), "by": (user or {}).get("name") or (user or {}).get("email") or "Sistema",
                                 "action": action, "detail": detail, **extra})


async def _wallet() -> dict:
    return await db.lb_wallet.find_one({"_id": "wallet"}) or {"annual": 0, "two_years": 0}


async def _client_late(cid: str | None) -> bool:
    from gestao import today
    return bool(cid) and bool(await db.gestao_receivables.find_one({"plan_client_id": cid, "status": "open", "due_date": {"$lt": today()}}, {"_id": 1}))


async def device_state(d: dict) -> str:
    """active | expired | blocked | inactive (never activated)."""
    from gestao import today
    if d.get("blocked"):
        return "blocked"
    if not d.get("expires_at"):
        return "inactive"
    if d.get("keep_unlocked"):
        return "active"  # liberado mesmo vencido, até a próxima ativação/desbloqueio
    if d["expires_at"] < today() or await _client_late(d.get("gestao_client_id")):
        return "expired"
    return "active"


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/launcher")

    @r.post("/files")
    async def upload(file: UploadFile = File(...), user=Depends(approved_user)):
        if not (file.content_type or "").startswith("image/"):
            raise HTTPException(400, "Envie uma imagem (PNG, JPG ou WEBP)")
        raw = await file.read()
        if len(raw) > 5 * 1024 * 1024:
            raise HTTPException(400, "Imagem maior que 5 MB")
        att = await save_file(raw, file.filename or "imagem.png", file.content_type, uploaded_by=str(user["_id"]))
        await db.files.update_one({"_id": att["file_id"]}, {"$set": {"purpose": "launcher"}})
        return {"file_id": att["file_id"]}

    # ---- itens (apps, banners, fundos) e layouts ----
    @r.get("/items")
    async def list_items(user=Depends(approved_user)):
        return [_out(d) for d in await db.lb_items.find({}).sort([("kind", 1), ("order", 1), ("name", 1)]).to_list(1000)]

    @r.post("/items")
    async def add_item(body: ItemIn, user=Depends(approved_user)):
        d = {"_id": new_id(), **body.model_dump(), "created_at": now_iso()}
        await db.lb_items.insert_one(d)
        await _log(user, "Launcher", f"Adicionou {body.kind} {body.name}")
        return _out(d)

    @r.put("/items/{iid}")
    async def edit_item(iid: str, body: ItemIn, user=Depends(approved_user)):
        if not (await db.lb_items.update_one({"_id": iid}, {"$set": body.model_dump()})).matched_count:
            raise HTTPException(404, "Item não encontrado")
        return {"ok": True}

    @r.delete("/items/{iid}")
    async def del_item(iid: str, user=Depends(approved_user)):
        d = await db.lb_items.find_one({"_id": iid})
        if not d:
            raise HTTPException(404, "Item não encontrado")
        await db.lb_layouts.update_many({}, {"$pull": {"banner_ids": iid, "app_ids": iid}})
        await db.lb_layouts.update_many({"background_id": iid}, {"$set": {"background_id": None}})
        await db.lb_items.delete_one({"_id": iid})
        await _log(user, "Launcher", f"Excluiu {d['kind']} {d['name']}")
        return {"ok": True}

    @r.get("/layouts")
    async def list_layouts(user=Depends(approved_user)):
        counts = {g["_id"]: g["n"] async for g in db.lb_devices.aggregate([{"$group": {"_id": "$layout_id", "n": {"$sum": 1}}}])}
        return [{**_out(d), "devices": counts.get(d["_id"], 0)} for d in await db.lb_layouts.find({}).sort("name", 1).to_list(200)]

    @r.post("/layouts")
    async def add_layout(body: LayoutIn, user=Depends(approved_user)):
        d = {"_id": new_id(), **body.model_dump(), "created_at": now_iso()}
        await db.lb_layouts.insert_one(d)
        await _log(user, "Launcher", f"Criou o layout {body.name}")
        return _out(d)

    @r.put("/layouts/{lid}")
    async def edit_layout(lid: str, body: LayoutIn, user=Depends(approved_user)):
        if not (await db.lb_layouts.update_one({"_id": lid}, {"$set": body.model_dump()})).matched_count:
            raise HTTPException(404, "Layout não encontrado")
        await _log(user, "Launcher", f"Editou o layout {body.name}")
        return {"ok": True}

    @r.delete("/layouts/{lid}")
    async def del_layout(lid: str, user=Depends(approved_user)):
        d = await db.lb_layouts.find_one({"_id": lid})
        if not d:
            raise HTTPException(404, "Layout não encontrado")
        await db.lb_devices.update_many({"layout_id": lid}, {"$set": {"layout_id": None}})
        await db.lb_layouts.delete_one({"_id": lid})
        await _log(user, "Launcher", f"Excluiu o layout {d['name']}")
        return {"ok": True}

    # ---- aparelhos ----
    @r.get("/devices")
    async def list_devices(user=Depends(approved_user)):
        docs = await db.lb_devices.find({}).sort("created_at", -1).to_list(5000)
        names = {c["_id"]: c["name"] for c in await db.gestao_clients.find({"_id": {"$in": [d.get("gestao_client_id") for d in docs if d.get("gestao_client_id")]}}, {"name": 1}).to_list(5000)}
        return [{**_out(d), "state": await device_state(d), "client_name": names.get(d.get("gestao_client_id"), "")} for d in docs]

    async def _save_device(body: DeviceIn, did: str | None) -> dict:
        code = _norm(body.code)
        if await db.lb_devices.find_one({"code": code, "_id": {"$ne": did}}, {"_id": 1}):
            raise HTTPException(400, "Já existe um aparelho com esse código")
        return {**body.model_dump(), "code": code}

    @r.post("/devices")
    async def add_device(body: DeviceIn, user=Depends(approved_user)):
        d = {"_id": new_id(), **await _save_device(body, None), "expires_at": None, "blocked": False, "created_at": now_iso()}
        await db.lb_devices.insert_one(d)
        await _log(user, "Aparelho", f"Cadastrou {d['code']} {body.name}".strip())
        return _out(d)

    @r.put("/devices/{did}")
    async def edit_device(did: str, body: DeviceIn, user=Depends(approved_user)):
        if not (await db.lb_devices.update_one({"_id": did}, {"$set": await _save_device(body, did)})).matched_count:
            raise HTTPException(404, "Aparelho não encontrado")
        return {"ok": True}

    @r.delete("/devices/{did}")
    async def del_device(did: str, user=Depends(approved_user)):
        d = await db.lb_devices.find_one({"_id": did})
        if not d:
            raise HTTPException(404, "Aparelho não encontrado")
        await db.lb_devices.delete_one({"_id": did})
        await _log(user, "Aparelho", f"Excluiu {d['code']}")
        return {"ok": True}

    @r.post("/devices/{did}/activate")
    async def activate(did: str, body: ActivateIn, user=Depends(approved_user)):
        """Gasta 1 crédito (anual ou 2 anos) da revenda do aparelho, ou da carteira principal, e soma o prazo."""
        from gestao import today
        d = await db.lb_devices.find_one({"_id": did})
        if not d:
            raise HTTPException(404, "Aparelho não encontrado")
        coll, key = (db.lb_resellers, d["reseller_id"]) if d.get("reseller_id") else (db.lb_wallet, "wallet")
        if not (await coll.update_one({"_id": key, body.plan: {"$gte": 1}}, {"$inc": {body.plan: -1}})).modified_count:
            raise HTTPException(400, "Sem créditos " + ("anuais" if body.plan == "annual" else "de 2 anos"))
        start = max(d.get("expires_at") or today(), today())
        exp = (date.fromisoformat(start) + timedelta(days=PLAN_DAYS[body.plan])).isoformat()
        await db.lb_devices.update_one({"_id": did}, {"$set": {"expires_at": exp, "blocked": False, "keep_unlocked": False}})
        await _log(user, "Ativação", f"{d['code']} até {exp[8:10]}/{exp[5:7]}/{exp[:4]}", plan=body.plan, credits=-1)
        return {"ok": True, "expires_at": exp}

    @r.post("/devices/{did}/{action}")
    async def device_action(did: str, action: Literal["block", "unblock", "keep_unlocked"], user=Depends(approved_user)):
        patch = {"block": {"blocked": True}, "unblock": {"blocked": False, "keep_unlocked": False}, "keep_unlocked": {"blocked": False, "keep_unlocked": True}}[action]
        d = await db.lb_devices.find_one_and_update({"_id": did}, {"$set": patch})
        if not d:
            raise HTTPException(404, "Aparelho não encontrado")
        await _log(user, "Aparelho", f"{ {'block': 'Bloqueou', 'unblock': 'Desbloqueou', 'keep_unlocked': 'Liberou mesmo vencido'}[action]} {d['code']}")
        return {"ok": True}

    # ---- créditos, revendas, logs, resumo ----
    @r.get("/summary")
    async def summary(user=Depends(approved_user)):
        from gestao import today
        devs = await db.lb_devices.find({}).to_list(5000)
        soon = (date.fromisoformat(today()) + timedelta(days=7)).isoformat()
        states = [await device_state(d) for d in devs]
        w = await _wallet()
        return {"wallet": {"annual": w.get("annual", 0), "two_years": w.get("two_years", 0)}, "devices": len(devs),
                "active": states.count("active"), "expired": states.count("expired"), "blocked": states.count("blocked"),
                "expiring": sum(1 for d, s in zip(devs, states) if s == "active" and d["expires_at"] <= soon),
                "resellers": await db.lb_resellers.count_documents({}), "layouts": await db.lb_layouts.count_documents({}),
                "apps": await db.lb_items.count_documents({"kind": "app"}), "company_id": CURRENT_COMPANY.get()}

    @r.post("/credits")
    async def recharge(body: CreditsIn, user=Depends(approved_user)):
        if user.get("role") != "admin":
            raise HTTPException(403, "Só o administrador lança recargas")
        if body.qty == 0:
            raise HTTPException(400, "Informe a quantidade")
        w = await _wallet()
        if w.get(body.plan, 0) + body.qty < 0:
            raise HTTPException(400, "O saldo não pode ficar negativo")
        await db.lb_wallet.update_one({"_id": "wallet"}, {"$inc": {body.plan: body.qty}}, upsert=True)
        await _log(user, "Recarga", f"{body.qty:+d} crédito(s) {'anual' if body.plan == 'annual' else '2 anos'}", plan=body.plan, credits=body.qty)
        return {"ok": True}

    @r.get("/resellers")
    async def list_resellers(user=Depends(approved_user)):
        counts = {g["_id"]: g["n"] async for g in db.lb_devices.aggregate([{"$group": {"_id": "$reseller_id", "n": {"$sum": 1}}}])}
        return [{**_out(d), "devices": counts.get(d["_id"], 0)} for d in await db.lb_resellers.find({}).sort("name", 1).to_list(500)]

    @r.post("/resellers")
    async def add_reseller(body: ResellerIn, user=Depends(approved_user)):
        d = {"_id": new_id(), **body.model_dump(), "annual": 0, "two_years": 0, "created_at": now_iso()}
        await db.lb_resellers.insert_one(d)
        await _log(user, "Revenda", f"Cadastrou a revenda {body.name}")
        return _out(d)

    @r.post("/resellers/{rid}/credits")
    async def send_credits(rid: str, body: CreditsIn, user=Depends(approved_user)):
        """Envia (qty > 0) ou recolhe (qty < 0) créditos entre a carteira principal e a revenda."""
        rv = await db.lb_resellers.find_one({"_id": rid})
        if not rv:
            raise HTTPException(404, "Revenda não encontrada")
        if body.qty == 0:
            raise HTTPException(400, "Informe a quantidade")
        src, dst = (db.lb_wallet, "wallet"), (db.lb_resellers, rid)
        if body.qty < 0:
            src, dst = dst, src
        n = abs(body.qty)
        if not (await src[0].update_one({"_id": src[1], body.plan: {"$gte": n}}, {"$inc": {body.plan: -n}})).modified_count:
            raise HTTPException(400, "Créditos insuficientes")
        await dst[0].update_one({"_id": dst[1]}, {"$inc": {body.plan: n}}, upsert=True)
        await _log(user, "Créditos enviados" if body.qty > 0 else "Créditos recolhidos", f"{n} {'anual' if body.plan == 'annual' else '2 anos'} {'para' if body.qty > 0 else 'de'} {rv['name']}", plan=body.plan, credits=-body.qty)
        return {"ok": True}

    @r.delete("/resellers/{rid}")
    async def del_reseller(rid: str, user=Depends(approved_user)):
        rv = await db.lb_resellers.find_one({"_id": rid})
        if not rv:
            raise HTTPException(404, "Revenda não encontrada")
        if rv.get("annual") or rv.get("two_years"):
            raise HTTPException(400, "Recolha os créditos da revenda antes de excluir")
        await db.lb_devices.update_many({"reseller_id": rid}, {"$set": {"reseller_id": None}})
        await db.lb_resellers.delete_one({"_id": rid})
        await _log(user, "Revenda", f"Excluiu a revenda {rv['name']}")
        return {"ok": True}

    @r.get("/logs")
    async def logs(kind: str = "", user=Depends(approved_user)):
        q = {"action": {"$in": ["Recarga"]}} if kind == "recharges" else {"action": {"$in": ["Créditos enviados", "Créditos recolhidos"]}} if kind == "sent" else {}
        return [_out(d) for d in await db.lb_logs.find(q).sort("at", -1).to_list(300)]

    # ---- público: a TV Box ----
    async def _public(company: str):
        CURRENT_COMPANY.set(company)
        if not await db.companies.find_one({"_id": company}, {"_id": 1}) and company != "company_1":
            raise HTTPException(404, "Painel não encontrado")

    @r.get("/{company}/img/{file_id}")
    async def public_img(company: str, file_id: str):
        await _public(company)
        rec = await db.files.find_one({"_id": file_id, "purpose": "launcher", "is_deleted": False})
        if not rec:
            raise HTTPException(404, "Imagem não encontrada")
        resp = await asyncio.to_thread(open_stream, rec["storage_path"])
        return StreamingResponse(resp.iter_content(chunk_size=256 * 1024), media_type=rec["content_type"],
                                 headers={"Cache-Control": "public, max-age=86400"})

    @r.get("/{company}/device/{code}")
    async def device_config(company: str, code: str, request: Request):
        await _public(company)
        d = await db.lb_devices.find_one({"code": _norm(code)})
        if not d:
            return {"status": "unknown", "code": _norm(code), "message": "Aparelho não cadastrado. Informe este código ao seu revendedor."}
        await db.lb_devices.update_one({"_id": d["_id"]}, {"$set": {"last_seen": now_iso()}})
        state = await device_state(d)
        host = request.headers.get("x-forwarded-host") or request.url.netloc
        base = f"https://{host}/api/launcher/{company}/img/"
        img = lambda fid: base + fid if fid else None  # noqa: E731
        out = {"status": state, "code": d["code"], "expires_at": d.get("expires_at")}
        if state != "active":
            brand = await db.settings.find_one({"_id": "gestao"}, {"pix": 1}) or {}
            out["message"] = {"expired": "Sua assinatura venceu. Faça o pagamento para liberar.", "blocked": "Aparelho bloqueado. Fale com seu revendedor.",
                              "inactive": "Aparelho ainda não ativado. Fale com seu revendedor."}[state]
            out["pix"] = brand.get("pix") or ""
            return out
        lay = await db.lb_layouts.find_one({"_id": d.get("layout_id")}) or {}
        ids = [*lay.get("banner_ids", []), *lay.get("app_ids", []), lay.get("background_id")]
        items = {i["_id"]: i for i in await db.lb_items.find({"_id": {"$in": [x for x in ids if x]}}).to_list(200)}
        pick = lambda xs: [{"name": items[x]["name"], "image": img(items[x].get("file_id")), "link": items[x].get("link", "")} for x in xs if x in items]  # noqa: E731
        bg = items.get(lay.get("background_id")) or {}
        out["layout"] = {"name": lay.get("name"), "logo": img(lay.get("logo_file_id")), "background": img(bg.get("file_id")),
                         "message": lay.get("message", ""), "banners": pick(lay.get("banner_ids", [])), "apps": pick(lay.get("app_ids", []))}
        return out

    return r
