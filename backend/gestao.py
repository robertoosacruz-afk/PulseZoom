"""Pulse Gestão: own customer base, products, sales and accounts receivable (money in cents)."""
import calendar
import re
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from core import db, new_id, now_iso

TZ = ZoneInfo("America/Sao_Paulo")
PAYMENTS = ("dinheiro", "pix", "cartao", "prazo")
DATE_RE = r"^\d{4}-\d{2}-\d{2}$"


def today() -> str:
    return datetime.now(TZ).date().isoformat()


def add_months(iso: str, n: int) -> str:
    d = date.fromisoformat(iso)
    y, m = divmod(d.month - 1 + n, 12)
    y, m = d.year + y, m + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1])).isoformat()


def out(d: dict) -> dict:
    return {"id": d["_id"], **{k: v for k, v in d.items() if k != "_id"}}


def search_q(q: str, fields: tuple[str, ...]) -> dict:
    if not q.strip():
        return {}
    rx = {"$regex": re.escape(q.strip()), "$options": "i"}
    return {"$or": [{f: rx} for f in fields]}


class Address(BaseModel):
    street: str = Field("", max_length=160)
    number: str = Field("", max_length=20)
    district: str = Field("", max_length=80)
    city: str = Field("", max_length=80)
    state: str = Field("", max_length=2)
    zip: str = Field("", max_length=10)


class ClientIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field("", max_length=30)
    document: str = Field("", max_length=20)
    email: str = Field("", max_length=120)
    address: Address = Field(default_factory=Address)
    birth_date: str | None = Field(None, pattern=DATE_RE)
    notes: str = Field("", max_length=2000)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Informe o nome")
        return v.strip()


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    code: str = Field("", max_length=40)
    price_cents: int = Field(ge=0, le=10**10)
    active: bool = True


class SaleItem(BaseModel):
    product_id: str
    qty: int = Field(ge=1, le=100000)
    unit_cents: int = Field(ge=0, le=10**10)


class SaleIn(BaseModel):
    client_id: str
    items: list[SaleItem] = Field(min_length=1, max_length=100)
    discount_cents: int = Field(0, ge=0)
    payment: Literal[PAYMENTS]
    installments: int = Field(1, ge=1, le=48)
    first_due: str | None = Field(None, pattern=DATE_RE)
    sale_date: str | None = Field(None, pattern=DATE_RE)
    quote_id: str | None = None


async def build_items(raw: list[SaleItem]) -> tuple[list[dict], int]:
    prods = {p["_id"]: p for p in await db.gestao_products.find({"_id": {"$in": [i.product_id for i in raw]}}).to_list(100)}
    if len(prods) != len({i.product_id for i in raw}):
        raise HTTPException(400, "Produto não encontrado")
    items = [{"product_id": i.product_id, "name": prods[i.product_id]["name"], "qty": i.qty, "unit_cents": i.unit_cents,
              "total_cents": i.qty * i.unit_cents} for i in raw]
    return items, sum(i["total_cents"] for i in items)


class PayIn(BaseModel):
    paid_date: str = Field(pattern=DATE_RE)
    method: Literal["dinheiro", "pix", "cartao"]


async def _get(coll, _id: str, what: str) -> dict:
    d = await coll.find_one({"_id": _id})
    if not d:
        raise HTTPException(404, f"{what} não encontrado")
    return d


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/api/gestao", dependencies=[Depends(approved_user)])

    # ---------------- Clients ----------------
    @r.get("/clients")
    async def list_clients(q: str = "", status: Literal["active", "cancelled", "all"] = "active"):
        st = {} if status == "all" else {"status": "cancelled"} if status == "cancelled" else {"status": {"$ne": "cancelled"}}
        docs = await db.gestao_clients.find({**search_q(q, ("name", "phone", "document", "email")), **st}).sort("name", 1).to_list(5000)
        return [out(d) for d in docs]

    @r.post("/clients/{cid}/cancel")
    async def cancel_client(cid: str):
        """Cancels the registration without deleting it: history stays, it leaves the client count and the sale picker."""
        await _get(db.gestao_clients, cid, "Cliente")
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {"status": "cancelled", "cancelled_at": now_iso()}})
        return {"ok": True}

    @r.post("/clients/{cid}/reactivate")
    async def reactivate_client(cid: str):
        await _get(db.gestao_clients, cid, "Cliente")
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {"status": "active"}, "$unset": {"cancelled_at": ""}})
        return {"ok": True}

    @r.post("/clients")
    async def create_client(body: ClientIn):
        from gestao_import import client_keys
        doc = {"_id": new_id(), **body.model_dump(), "created_at": now_iso(), **client_keys(body.document, body.phone)}
        await db.gestao_clients.insert_one(doc)
        return out(doc)

    @r.put("/clients/{cid}")
    async def update_client(cid: str, body: ClientIn):
        await _get(db.gestao_clients, cid, "Cliente")
        from gestao_import import client_keys
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {**body.model_dump(), "updated_at": now_iso(), **client_keys(body.document, body.phone)}})
        await db.gestao_sales.update_many({"client_id": cid}, {"$set": {"client_name": body.name}})
        await db.gestao_receivables.update_many({"client_id": cid}, {"$set": {"client_name": body.name}})
        return out(await db.gestao_clients.find_one({"_id": cid}))

    @r.get("/clients/{cid}")
    async def client_detail(cid: str):
        c = await _get(db.gestao_clients, cid, "Cliente")
        sales = await db.gestao_sales.find({"client_id": cid}).sort("created_at", -1).to_list(500)
        owed = await db.gestao_receivables.find({"client_id": cid, "status": "open"}).to_list(2000)
        return {**out(c), "sales": [out(s) for s in sales], "owed_cents": sum(x["amount_cents"] for x in owed)}

    @r.delete("/clients/{cid}")
    async def delete_client(cid: str):
        if await db.gestao_sales.count_documents({"client_id": cid, "status": "active"}):
            raise HTTPException(409, "Este cliente tem vendas. Cancele as vendas antes de excluir.")
        await db.gestao_clients.delete_one({"_id": cid})
        return {"ok": True}

    # ---------------- Products ----------------
    @r.get("/products")
    async def list_products(q: str = ""):
        docs = await db.gestao_products.find(search_q(q, ("name", "code"))).sort("name", 1).to_list(2000)
        return [out(d) for d in docs]

    @r.post("/products")
    async def create_product(body: ProductIn):
        doc = {"_id": new_id(), **body.model_dump(), "name": body.name.strip(), "created_at": now_iso()}
        await db.gestao_products.insert_one(doc)
        return out(doc)

    @r.put("/products/{pid}")
    async def update_product(pid: str, body: ProductIn):
        await _get(db.gestao_products, pid, "Produto")
        await db.gestao_products.update_one({"_id": pid}, {"$set": {**body.model_dump(), "name": body.name.strip(), "updated_at": now_iso()}})
        return out(await db.gestao_products.find_one({"_id": pid}))

    @r.delete("/products/{pid}")
    async def delete_product(pid: str):
        await db.gestao_products.delete_one({"_id": pid})
        return {"ok": True}

    # ---------------- Sales ----------------
    @r.get("/sales")
    async def list_sales(month: str = ""):
        q = {"sale_date": {"$regex": f"^{re.escape(month)}"}} if month else {}
        docs = await db.gestao_sales.find(q).sort([("sale_date", -1), ("created_at", -1)]).to_list(2000)
        return [out(d) for d in docs]

    @r.post("/sales")
    async def create_sale(body: SaleIn, user=Depends(approved_user)):
        quote = None
        if body.quote_id:  # atomic claim: one quote can become only one sale, always for the quote's own client
            quote = await db.gestao_quotes.find_one_and_update({"_id": body.quote_id, "status": "open"}, {"$set": {"status": "approving"}})
            if not quote:
                raise HTTPException(400, "Orçamento não está mais em aberto")
        try:
            return await _insert_sale(body, user, quote)
        except Exception:
            if quote:
                await db.gestao_quotes.update_one({"_id": quote["_id"], "status": "approving"}, {"$set": {"status": "open"}})
            raise

    async def _insert_sale(body: SaleIn, user: dict, quote: dict | None) -> dict:
        client = await _get(db.gestao_clients, quote["client_id"] if quote else body.client_id, "Cliente")
        if client.get("status") == "cancelled":
            raise HTTPException(400, "Este cliente está com o cadastro cancelado. Reative-o para vender.")
        items, subtotal = await build_items(body.items)
        if body.discount_cents > subtotal:
            raise HTTPException(400, "O desconto é maior que o valor da venda")
        total = subtotal - body.discount_cents
        prazo = body.payment == "prazo"
        if prazo and not body.first_due:
            raise HTTPException(400, "Informe o primeiro vencimento")
        n = body.installments if prazo else 1
        sid = new_id()
        sale = {"_id": sid, "client_id": client["_id"], "client_name": client["name"], "items": items,
                "subtotal_cents": subtotal, "discount_cents": body.discount_cents, "total_cents": total,
                "payment": body.payment, "installments": n, "first_due": body.first_due if prazo else None,
                "sale_date": body.sale_date or today(), "status": "active",
                "created_by": user["_id"], "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso(),
                "quote_id": body.quote_id}
        await db.gestao_sales.insert_one(sale)
        if body.quote_id:
            await db.gestao_quotes.update_one({"_id": body.quote_id}, {"$set": {"status": "approved", "sale_id": sid, "approved_at": now_iso()}})
        if prazo:
            base, rest = divmod(total, n)
            await db.gestao_receivables.insert_many([{
                "_id": new_id(), "sale_id": sid, "client_id": client["_id"], "client_name": client["name"],
                "number": k + 1, "of": n, "amount_cents": base + (rest if k == 0 else 0),
                "due_date": add_months(body.first_due, k), "status": "open", "created_at": now_iso()} for k in range(n)])
        return out(sale)

    @r.post("/sales/{sid}/cancel")
    async def cancel_sale(sid: str):
        s = await _get(db.gestao_sales, sid, "Venda")
        if s["status"] != "active":
            raise HTTPException(400, "Venda já cancelada")
        await db.gestao_sales.update_one({"_id": sid}, {"$set": {"status": "cancelled", "cancelled_at": now_iso()}})
        await db.gestao_receivables.update_many({"sale_id": sid, "status": "open"}, {"$set": {"status": "cancelled"}})
        return {"ok": True}

    # ---------------- Receivables ----------------
    @r.get("/receivables")
    async def list_receivables(filter: Literal["open", "overdue", "today", "upcoming", "paid"] = "open"):
        t = today()
        q = {"paid": {"status": "paid"}, "open": {"status": "open"},
             "overdue": {"status": "open", "due_date": {"$lt": t}}, "today": {"status": "open", "due_date": t},
             "upcoming": {"status": "open", "due_date": {"$gt": t}}}[filter]
        sort = [("paid_date", -1)] if filter == "paid" else [("due_date", 1)]
        return [out(d) for d in await db.gestao_receivables.find(q).sort(sort).to_list(2000)]

    @r.post("/receivables/{rid}/pay")
    async def pay(rid: str, body: PayIn):
        res = await db.gestao_receivables.update_one({"_id": rid, "status": "open"}, {"$set": {
            "status": "paid", "paid_date": body.paid_date, "paid_method": body.method, "paid_at": now_iso()}})
        if not res.modified_count:
            raise HTTPException(404, "Parcela não encontrada ou já paga")
        return out(await db.gestao_receivables.find_one({"_id": rid}))

    # ---------------- Summary ----------------
    @r.get("/summary")
    async def summary():
        t = today()
        month = t[:7]
        months = [add_months(f"{month}-01", -k)[:7] for k in range(11, -1, -1)]
        agg = await db.gestao_sales.aggregate([
            {"$match": {"status": {"$in": ["active", "cancelled"]}, "sale_date": {"$gte": f"{months[0]}-01"}}},
            {"$group": {"_id": {"m": {"$substr": ["$sale_date", 0, 7]}, "s": "$status"}, "total": {"$sum": "$total_cents"}, "n": {"$sum": 1}}}]).to_list(48)
        by_month = {a["_id"]["m"]: a["total"] for a in agg if a["_id"]["s"] == "active"}
        cancelled = {a["_id"]["m"]: (a["total"], a["n"]) for a in agg if a["_id"]["s"] == "cancelled"}
        open_recs = await db.gestao_receivables.find({"status": "open"}, {"amount_cents": 1, "due_date": 1}).to_list(10000)
        paid = await db.gestao_receivables.aggregate([
            {"$match": {"status": "paid", "paid_date": {"$regex": f"^{month}"}}},
            {"$group": {"_id": None, "t": {"$sum": "$amount_cents"}}}]).to_list(1)
        cash = await db.gestao_sales.aggregate([
            {"$match": {"status": "active", "payment": {"$ne": "prazo"}, "sale_date": {"$regex": f"^{month}"}}},
            {"$group": {"_id": None, "t": {"$sum": "$total_cents"}}}]).to_list(1)
        exp = await db.gestao_expenses.aggregate([
            {"$match": {"date": {"$regex": f"^{month}"}}}, {"$group": {"_id": None, "t": {"$sum": "$amount_cents"}}}]).to_list(1)
        expenses = exp[0]["t"] if exp else 0
        return {
            "expenses_month_cents": expenses, "profit_month_cents": by_month.get(month, 0) - expenses,
            "quotes_open": await db.gestao_quotes.count_documents({"status": "open"}),
            "cash_open": bool(await db.gestao_cash.find_one({"status": "open"}, {"_id": 1})),
            "month": month, "month_total_cents": by_month.get(month, 0),
            "month_sales": await db.gestao_sales.count_documents({"status": "active", "sale_date": {"$regex": f"^{month}"}}),
            "clients": await db.gestao_clients.count_documents({"status": {"$ne": "cancelled"}}),
            "products": await db.gestao_products.count_documents({}),
            "open_count": len(open_recs), "open_cents": sum(x["amount_cents"] for x in open_recs),
            "overdue_count": sum(1 for x in open_recs if x["due_date"] < t),
            "received_month_cents": (paid[0]["t"] if paid else 0) + (cash[0]["t"] if cash else 0),
            "chart": [{"month": m, "total_cents": by_month.get(m, 0), "cancelled_cents": cancelled.get(m, (0, 0))[0],
                       "cancelled_count": cancelled.get(m, (0, 0))[1]} for m in months],
        }

    return r
