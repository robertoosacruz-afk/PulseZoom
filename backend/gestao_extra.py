"""Pulse Gestão phase 2: quotes, expenses, the store's cash register and reminder settings (money in cents)."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from core import db, new_id, now_iso
from gestao import DATE_RE, SaleItem, _get, build_items, out, today

DEFAULT_REMINDER = ("Olá, {nome}! Passando para lembrar do pagamento pendente:\n{parcelas}\n"
                    "Total: *{valor}*\nSe já pagou, por favor desconsidere. Obrigado!")
EXPENSE_CATEGORIES = ("Aluguel", "Fornecedores", "Salários", "Impostos", "Marketing", "Contas", "Outros")


class QuoteIn(BaseModel):
    client_id: str
    items: list[SaleItem] = Field(min_length=1, max_length=100)
    discount_cents: int = Field(0, ge=0)
    valid_until: str | None = Field(None, pattern=DATE_RE)
    notes: str = Field("", max_length=2000)


class ExpenseIn(BaseModel):
    description: str = Field(min_length=1, max_length=160)
    category: str = Field("Outros", max_length=40)
    amount_cents: int = Field(gt=0, le=10**10)
    date: str = Field(pattern=DATE_RE)
    method: Literal["dinheiro", "pix", "cartao", "boleto"] = "pix"


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class CashOpenIn(BaseModel):
    opening_cents: int = Field(0, ge=0, le=10**10)


class CashMoveIn(BaseModel):
    type: Literal["sangria", "suprimento"]
    amount_cents: int = Field(gt=0, le=10**10)
    note: str = Field("", max_length=160)


class CashCloseIn(BaseModel):
    counted_cents: int = Field(ge=0, le=10**10)


class GSettingsIn(BaseModel):
    reminders_enabled: bool = True
    reminder_template: str = Field(min_length=1, max_length=2000)


async def get_gsettings() -> dict:
    d = await db.settings.find_one({"_id": "gestao"}) or {}
    return {"reminders_enabled": d.get("reminders_enabled", True), "reminder_template": d.get("reminder_template") or DEFAULT_REMINDER}


def _by(user: dict) -> dict:
    return {"by": user["_id"], "by_name": user.get("name") or user.get("email")}


async def cash_view(c: dict) -> dict:
    """The register with what should be in the drawer: opening + cash in (sales, installments, top-ups) - withdrawals - cash expenses."""
    if c.get("snapshot"):  # closed registers keep the figures of the moment they were closed
        return {**out(c), **c["snapshot"]}
    end = c.get("closed_at") or "9999"
    rng = {"$gte": c["opened_at"], "$lte": end}
    sales = await db.gestao_sales.find({"status": "active", "payment": "dinheiro", "created_at": rng}, {"total_cents": 1}).to_list(10000)
    recs = await db.gestao_receivables.find({"status": "paid", "paid_method": "dinheiro", "paid_at": rng}, {"amount_cents": 1}).to_list(10000)
    exps = await db.gestao_expenses.find({"method": "dinheiro", "created_at": rng}, {"amount_cents": 1}).to_list(10000)
    moves = c.get("movements", [])
    parts = {"sales_cents": sum(x["total_cents"] for x in sales), "installments_cents": sum(x["amount_cents"] for x in recs),
             "expenses_cents": sum(x["amount_cents"] for x in exps),
             "supply_cents": sum(m["amount_cents"] for m in moves if m["type"] == "suprimento"),
             "withdraw_cents": sum(m["amount_cents"] for m in moves if m["type"] == "sangria")}
    expected = c["opening_cents"] + parts["sales_cents"] + parts["installments_cents"] + parts["supply_cents"] - parts["withdraw_cents"] - parts["expenses_cents"]
    return {**out(c), **parts, "expected_cents": expected}


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/api/gestao", dependencies=[Depends(approved_user)])

    # ---------------- Quotes ----------------
    async def _quote_doc(body: QuoteIn) -> dict:
        client = await _get(db.gestao_clients, body.client_id, "Cliente")
        items, subtotal = await build_items(body.items)
        if body.discount_cents > subtotal:
            raise HTTPException(400, "O desconto é maior que o valor do orçamento")
        return {"client_id": client["_id"], "client_name": client["name"], "items": items, "subtotal_cents": subtotal,
                "discount_cents": body.discount_cents, "total_cents": subtotal - body.discount_cents,
                "valid_until": body.valid_until, "notes": body.notes}

    @r.get("/quotes")
    async def list_quotes(status: Literal["all", "open", "approved", "rejected"] = "all"):
        q = {} if status == "all" else {"status": status}
        return [out(d) for d in await db.gestao_quotes.find(q).sort("created_at", -1).to_list(2000)]

    @r.post("/quotes")
    async def create_quote(body: QuoteIn, user=Depends(approved_user)):
        n = await db.counters.find_one_and_update({"_id": "gestao_quote"}, {"$inc": {"n": 1}}, upsert=True, return_document=True)
        doc = {"_id": new_id(), "number": n["n"], **(await _quote_doc(body)), "status": "open",
               "created_by_name": user.get("name") or user.get("email"), "created_at": now_iso()}
        await db.gestao_quotes.insert_one(doc)
        return out(doc)

    @r.put("/quotes/{qid}")
    async def update_quote(qid: str, body: QuoteIn):
        res = await db.gestao_quotes.update_one({"_id": qid, "status": "open"}, {"$set": {**(await _quote_doc(body)), "updated_at": now_iso()}})
        if not res.matched_count:
            raise HTTPException(400, "Só dá para editar orçamentos em aberto")
        return out(await db.gestao_quotes.find_one({"_id": qid}))

    @r.post("/quotes/{qid}/reject")
    async def reject_quote(qid: str):
        res = await db.gestao_quotes.update_one({"_id": qid, "status": "open"}, {"$set": {"status": "rejected", "rejected_at": now_iso()}})
        if not res.modified_count:
            raise HTTPException(400, "Orçamento não está em aberto")
        return {"ok": True}

    @r.delete("/quotes/{qid}")
    async def delete_quote(qid: str):
        q = await _get(db.gestao_quotes, qid, "Orçamento")
        if q["status"] == "approved":
            raise HTTPException(400, "Orçamento aprovado virou venda e não pode ser excluído")
        await db.gestao_quotes.delete_one({"_id": qid})
        return {"ok": True}

    # ---------------- Expenses ----------------
    @r.get("/expenses")
    async def list_expenses(month: str = ""):
        q = {"date": {"$regex": f"^{month[:7]}"}} if month else {}
        return [out(d) for d in await db.gestao_expenses.find(q).sort([("date", -1), ("created_at", -1)]).to_list(2000)]

    async def _categories() -> list[str]:
        custom = (await db.settings.find_one({"_id": "gestao"}) or {}).get("expense_categories", [])
        return list(EXPENSE_CATEGORIES[:-1]) + sorted(custom, key=str.lower) + ["Outros"]

    @r.get("/expenses/categories")
    async def expense_categories():
        return await _categories()

    @r.post("/expenses/categories")
    async def add_category(body: CategoryIn):
        name = " ".join(body.name.split())
        if not name:
            raise HTTPException(400, "Informe o nome da categoria")
        if name.lower() in (c.lower() for c in await _categories()):
            raise HTTPException(400, "Essa categoria já existe")
        await db.settings.update_one({"_id": "gestao"}, {"$addToSet": {"expense_categories": name}}, upsert=True)
        return await _categories()

    @r.delete("/expenses/categories/{name}")
    async def remove_category(name: str):
        """Removes a custom category from the list; expenses already saved keep it."""
        await db.settings.update_one({"_id": "gestao"}, {"$pull": {"expense_categories": name}})
        return await _categories()

    @r.post("/expenses")
    async def create_expense(body: ExpenseIn, user=Depends(approved_user)):
        doc = {"_id": new_id(), **body.model_dump(), "description": body.description.strip(), **_by(user), "created_at": now_iso()}
        await db.gestao_expenses.insert_one(doc)
        return out(doc)

    @r.delete("/expenses/{eid}")
    async def delete_expense(eid: str):
        await db.gestao_expenses.delete_one({"_id": eid})
        return {"ok": True}

    # ---------------- Cash register (one for the store) ----------------
    @r.get("/cash/current")
    async def cash_current():
        c = await db.gestao_cash.find_one({"status": "open"})
        return await cash_view(c) if c else None

    @r.get("/cash/history")
    async def cash_history():
        return [await cash_view(c) for c in await db.gestao_cash.find({"status": "closed"}).sort("opened_at", -1).to_list(30)]

    @r.post("/cash/open")
    async def cash_open(body: CashOpenIn, user=Depends(approved_user)):
        doc = {"_id": new_id(), "status": "open", "opening_cents": body.opening_cents, "opened_at": now_iso(), "date": today(),
               "opened_by_name": user.get("name") or user.get("email"), "movements": []}
        # Only one register may be open at a time, even with simultaneous clicks.
        await db.gestao_cash.create_index("status", unique=True, name="one_open_register", partialFilterExpression={"status": "open"})
        try:
            await db.gestao_cash.insert_one(doc)
        except DuplicateKeyError:
            raise HTTPException(400, "O caixa já está aberto")
        return await cash_view(doc)

    @r.post("/cash/movement")
    async def cash_move(body: CashMoveIn, user=Depends(approved_user)):
        move = {"id": new_id(), **body.model_dump(), **_by(user), "at": now_iso()}
        res = await db.gestao_cash.update_one({"status": "open"}, {"$push": {"movements": move}})
        if not res.modified_count:
            raise HTTPException(400, "Abra o caixa primeiro")
        return await cash_view(await db.gestao_cash.find_one({"status": "open"}))

    @r.post("/cash/close")
    async def cash_close(body: CashCloseIn, user=Depends(approved_user)):
        c = await db.gestao_cash.find_one({"status": "open"})
        if not c:
            raise HTTPException(400, "O caixa não está aberto")
        closed_at = now_iso()
        view = await cash_view({**c, "closed_at": closed_at})
        keys = ("sales_cents", "installments_cents", "expenses_cents", "supply_cents", "withdraw_cents", "expected_cents")
        res = await db.gestao_cash.update_one({"_id": c["_id"], "status": "open", "movements": c.get("movements", [])}, {"$set": {
            "status": "closed", "closed_at": closed_at, "closed_by_name": user.get("name") or user.get("email"),
            "counted_cents": body.counted_cents, "closing_expected_cents": view["expected_cents"],
            "snapshot": {k: view[k] for k in keys}}})
        if not res.modified_count:
            raise HTTPException(409, "O caixa mudou enquanto você fechava. Confira os valores e tente de novo.")
        return await cash_view(await db.gestao_cash.find_one({"_id": c["_id"]}))

    # ---------------- Settings ----------------
    @r.get("/settings")
    async def read_gsettings():
        return await get_gsettings()

    @r.put("/settings")
    async def save_gsettings(body: GSettingsIn):
        await db.settings.update_one({"_id": "gestao"}, {"$set": {**body.model_dump(), "updated_at": now_iso()}}, upsert=True)
        return await get_gsettings()

    return r
