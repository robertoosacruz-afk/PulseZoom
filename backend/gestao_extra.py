"""Pulse Gestão phase 2: quotes, expenses, the store's cash register and reminder settings (money in cents)."""
import re
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from core import db, new_id, now_iso
from gestao import DATE_RE, TZ, SaleItem, _get, build_items, out, today, with_profit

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


class CashOpenIn(BaseModel):
    opening_cents: int = Field(0, ge=0, le=10**10)


class CashMoveIn(BaseModel):
    type: Literal["sangria", "suprimento"]
    amount_cents: int = Field(gt=0, le=10**10)
    note: str = Field("", max_length=160)


class CashCloseIn(BaseModel):
    counted_cents: int = Field(ge=0, le=10**10)


PAYMENT_METHODS = ["PIX", "Assinatura", "Parcelamento", "Cartão de débito", "Cartão de crédito", "Dinheiro"]
REMINDER_KINDS = ("before", "today", "overdue")
DEFAULT_TEMPLATES = {
    "before": "Olá, {nome}! Passando para lembrar que você tem pagamento vencendo em 3 dias:\n{parcelas}\nTotal: *{valor}*\nQualquer dúvida, é só responder aqui.",
    "today": "Olá, {nome}! Hoje é o dia do seu pagamento:\n{parcelas}\nTotal: *{valor}*\nSe já pagou, por favor desconsidere. Obrigado!",
    "overdue": DEFAULT_REMINDER,
}


class ReminderMediaIn(BaseModel):
    file_id: str = Field(max_length=80)
    kind: Literal["image", "video"]
    filename: str = Field(max_length=200)
    content_type: str = Field(max_length=100)
    size: int | None = None


class ReminderKindIn(BaseModel):
    enabled: bool = True
    time: str = Field("09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    template: str = Field(min_length=1, max_length=2000)
    media: ReminderMediaIn | None = None  # photo or video sent with the message (the text becomes its caption)


class CustomReminderIn(ReminderKindIn):
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=60)
    offset: int = Field(ge=-60, le=365)  # days after the due date (negative = before)


class CustomRemindersIn(BaseModel):
    items: list[CustomReminderIn] = Field(max_length=30)


class GSettingsIn(BaseModel):
    reminders: dict[str, ReminderKindIn]  # only before/today/overdue are kept; custom ones have their own endpoint
    pix_key: str = Field("", max_length=200)
    interval_s: int = Field(20, ge=5, le=600)  # pause between one customer's reminder and the next


class ReceiptTplIn(BaseModel):
    template: str = Field(min_length=1, max_length=2000)
    media: ReminderMediaIn | None = None


class ReceiptMediaIn(BaseModel):
    media: ReminderMediaIn | None = None


REFERRAL_THANKS = ("Olá {nome}! 🎉 Obrigado por indicar *{indicado}*.\n\nSua mensalidade foi paga pela indicação, você não precisa pagar nada agora. "
                   "Seu próximo vencimento é {vencimento}.\n\nIndique mais amigos e ganhe outras mensalidades! 💚")


REFERRAL_INVITE = ("Olá {nome}! 💚 Que tal indicar um amigo para a {empresa}?\n\n"
                   "Cada amigo que assinar com a sua indicação vale *{desconto} de desconto* na sua mensalidade. "
                   "É só pedir para ele mandar uma mensagem aqui dizendo que foi indicado por *{nome_completo}*.\n\nQuanto mais amigos, mais descontos! 🎁")


async def referral_cfg() -> dict:
    return {"enabled": False, "cents": 0, "cents_multi": 0, "bonus_every": 3, "bonus_cents": 5000, "notify": True, "notify_text": REFERRAL_THANKS,
            "invite_text": REFERRAL_INVITE, **((await db.settings.find_one({"_id": "gestao"}) or {}).get("referral") or {})}


class ReferralIn(BaseModel):
    enabled: bool = False
    cents: int = Field(0, ge=0, le=10_000_000)  # discount for a referrer with 1 screen (or no screens set)
    cents_multi: int = Field(0, ge=0, le=10_000_000)  # referrer with 2 or more screens (0 = same as above)
    bonus_every: int = Field(3, ge=0, le=100)  # every N referrals: reminder to pay the bonus Pix (0 = off)
    bonus_cents: int = Field(5000, ge=0, le=10_000_000)
    notify: bool = True  # WhatsApp to the referrer when the referral pays their monthly charge
    notify_text: str = Field(REFERRAL_THANKS, max_length=1500)
    invite_text: str = Field(REFERRAL_INVITE, max_length=1500)


class MediaLabelIn(BaseModel):
    label: str = Field("", max_length=60)


class PlanCostsIn(BaseModel):
    costs: dict[str, int]


class PromoFileIn(BaseModel):
    file_id: str = Field(max_length=80)
    filename: str = Field("", max_length=200)
    content_type: str = Field("", max_length=100)


class PromoTemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    message: str = Field("", max_length=2000)
    files: list[PromoFileIn] = Field(default_factory=list, max_length=5)


class PlanPricesIn(BaseModel):
    prices: dict[str, dict[str, int]]


class NameIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class RenameIn(BaseModel):
    old: str = Field(min_length=1, max_length=60)
    new: str = Field(min_length=1, max_length=60)


async def get_gsettings() -> dict:
    d = await db.settings.find_one({"_id": "gestao"}) or {}
    legacy_on, legacy_tpl = d.get("reminders_enabled", True), d.get("reminder_template")
    saved = d.get("reminders") or {}
    rem = {}
    for k in REMINDER_KINDS:
        base = {"enabled": legacy_on if k != "before" else False, "time": "09:00", "template": (legacy_tpl if k == "overdue" else None) or DEFAULT_TEMPLATES[k]}
        rem[k] = {**base, **saved.get(k, {})}
    for c in d.get("custom_reminders") or []:  # the store's own reminders run through the same engine (key c_<id>)
        rem[f"c_{c['id']}"] = c
    from gestao_docs import DEFAULT_RECEIPT
    receipt = {"template": DEFAULT_RECEIPT, "media": None, **(d.get("receipt") or {})}
    return {"reminders": rem, "last_runs": d.get("reminder_runs", {}), "pix_key": d.get("pix_key", ""), "receipt": receipt,
            "interval_s": d.get("reminder_interval_s", 20)}


async def auto_cash() -> None:
    """The register opens by itself at midnight and an old day's register closes at 23:59 of that day."""
    t = today()
    for c in await db.gestao_cash.find({"status": "open", "date": {"$lt": t}}).to_list(50):
        end = datetime.fromisoformat(f"{c['date']}T23:59:59.999999").replace(tzinfo=TZ).astimezone(timezone.utc).isoformat()
        view = await cash_view({**c, "closed_at": end})
        keys = ("sales_cents", "installments_cents", "expenses_cents", "supply_cents", "withdraw_cents", "expected_cents", "received_by_method", "received_cents")
        await db.gestao_cash.update_one({"_id": c["_id"], "status": "open"}, {"$set": {
            "status": "closed", "closed_at": end, "closed_by_name": "Fechamento automático", "counted_cents": view["expected_cents"],
            "closing_expected_cents": view["expected_cents"], "snapshot": {k: view[k] for k in keys}, "auto_closed": True}})
    # a day the shop already closed by hand is not reopened
    if not await db.gestao_cash.find_one({"$or": [{"status": "open"}, {"date": t}]}, {"_id": 1}):
        try:
            midnight = datetime.fromisoformat(f"{t}T00:00:00").replace(tzinfo=TZ).astimezone(timezone.utc).isoformat()  # sales since 00:00 count
            await db.gestao_cash.insert_one({"_id": new_id(), "status": "open", "opening_cents": 0, "opened_at": midnight, "date": t,
                                             "opened_by_name": "Abertura automática", "movements": [], "auto_opened": True})
        except DuplicateKeyError:
            pass


async def list_setting(key: str, defaults: list[str]) -> list[str]:
    d = await db.settings.find_one({"_id": "gestao"}) or {}
    if key in d:
        return d[key]
    if key == "expense_cats":  # first use: defaults + categories created before categories became editable
        return list(EXPENSE_CATEGORIES[:-1]) + sorted(d.get("expense_categories", []), key=str.lower) + ["Outros"]
    return list(defaults)


async def add_to_list(key: str, defaults: list[str], name: str) -> list[str]:
    name = " ".join(name.split())
    items = await list_setting(key, defaults)
    if name.lower() in (c.lower() for c in items):
        raise HTTPException(400, "Esse nome já existe")
    items.append(name)
    await db.settings.update_one({"_id": "gestao"}, {"$set": {key: items}}, upsert=True)
    return items


async def rename_in_list(key: str, defaults: list[str], old: str, new: str) -> list[str]:
    new = " ".join(new.split())
    items = await list_setting(key, defaults)
    if old not in items:
        raise HTTPException(404, "Item não encontrado")
    if new.lower() != old.lower() and new.lower() in (c.lower() for c in items):
        raise HTTPException(400, "Esse nome já existe")
    items[items.index(old)] = new
    await db.settings.update_one({"_id": "gestao"}, {"$set": {key: items}}, upsert=True)
    return items


async def remove_from_list(key: str, defaults: list[str], name: str) -> list[str]:
    items = [c for c in await list_setting(key, defaults) if c != name]
    if not items:
        raise HTTPException(400, "Deixe pelo menos um item na lista")
    await db.settings.update_one({"_id": "gestao"}, {"$set": {key: items}}, upsert=True)
    return items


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
    by_method: dict[str, int] = {}  # everything received in the period, any payment method (PIX, cartão...)
    for x in await db.gestao_receivables.find({"status": "paid", "paid_at": rng}, {"amount_cents": 1, "paid_method_label": 1, "paid_method": 1}).to_list(10000):
        k = x.get("paid_method_label") or x.get("paid_method") or "Outros"
        by_method[k] = by_method.get(k, 0) + x["amount_cents"]
    for x in await db.gestao_sales.find({"status": "active", "created_at": rng, "payment": {"$nin": ["prazo", "assinatura"]}}, {"total_cents": 1, "payment_label": 1, "payment": 1}).to_list(10000):
        k = x.get("payment_label") or x.get("payment") or "Outros"
        by_method[k] = by_method.get(k, 0) + x["total_cents"]
    parts = {"received_by_method": by_method, "received_cents": sum(by_method.values()), "sales_cents": sum(x["total_cents"] for x in sales), "installments_cents": sum(x["amount_cents"] for x in recs),
             "expenses_cents": sum(x["amount_cents"] for x in exps),
             "supply_cents": sum(m["amount_cents"] for m in moves if m["type"] == "suprimento"),
             "withdraw_cents": sum(m["amount_cents"] for m in moves if m["type"] == "sangria")}
    expected = c["opening_cents"] + parts["sales_cents"] + parts["installments_cents"] + parts["supply_cents"] - parts["withdraw_cents"] - parts["expenses_cents"]
    return {**out(c), **parts, "expected_cents": expected}


async def due_overview_data() -> dict:
    """Clients with a plan due date: on time vs overdue, and who is due yesterday / today / tomorrow / in 2 days (count and value)."""
    from gestao import add_days
    t = today()
    days = {"yesterday": add_days(t, -1), "today": t, "tomorrow": add_days(t, 1), "in2": add_days(t, 2)}
    res = {k: {"count": 0, "cents": 0} for k in ("active", "overdue", *days)}
    async for c in db.gestao_clients.find({"status": {"$ne": "cancelled"}, "plan.due_date": {"$type": "string", "$ne": ""}}, {"plan.due_date": 1, "plan.value_cents": 1}):
        due, v = c["plan"]["due_date"], c["plan"].get("value_cents") or 0
        for k in ["overdue" if due < t else "active", *[k for k, d in days.items() if d == due]]:
            res[k]["count"] += 1
            res[k]["cents"] += v
    res["total"] = res["active"]["count"] + res["overdue"]["count"]
    return res


def _brl(c: int) -> str:
    return f"R$ {c / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def daily_summary_text(d: dict, company: str | None) -> str:
    return (f"☀️ *Resumo do dia{(' · ' + company) if company else ''}*\n\n"
            f"📅 Vencem *hoje*: {d['today']['count']} ({_brl(d['today']['cents'])})\n"
            f"⏭️ Vencem *amanhã*: {d['tomorrow']['count']} ({_brl(d['tomorrow']['cents'])})\n"
            f"🔴 *Vencidos*: {d['overdue']['count']} ({_brl(d['overdue']['cents'])})\n"
            f"✅ Em dia: {d['active']['count']} de {d['total']}\n\n"
            "Veja no Pulse Zoom → Gestão → Financeiro.")


class DailySummaryIn(BaseModel):
    enabled: bool = False
    time: str = Field("08:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    phone: str = Field("", max_length=30)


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
    async def update_quote(qid: str, body: QuoteIn, user=Depends(approved_user)):
        res = await db.gestao_quotes.update_one({"_id": qid, "status": "open"}, {"$set": {**(await _quote_doc(body)), "updated_at": now_iso(),
                                                                                       "updated_by_name": _by(user)["by_name"]}})
        if not res.matched_count:
            raise HTTPException(400, "Só dá para editar orçamentos em aberto")
        return out(await db.gestao_quotes.find_one({"_id": qid}))

    @r.post("/quotes/{qid}/reject")
    async def reject_quote(qid: str, user=Depends(approved_user)):
        res = await db.gestao_quotes.update_one({"_id": qid, "status": "open"}, {"$set": {"status": "rejected", "rejected_at": now_iso(), "rejected_by_name": _by(user)["by_name"]}})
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

    @r.get("/profit")
    async def profit_report(month: str = Query(pattern=r"^\d{4}-\d{2}$")):
        sales = await with_profit(await db.gestao_sales.find({"status": "active", "sale_date": {"$regex": f"^{month}"}}).sort("sale_date", -1).to_list(5000))
        exp = await db.gestao_expenses.aggregate([{"$match": {"date": {"$regex": f"^{month}"}}}, {"$group": {"_id": None, "t": {"$sum": "$amount_cents"}}}]).to_list(1)
        sales_rev, sales_cost = sum(s["total_cents"] for s in sales), sum(s["cost_cents"] for s in sales)
        # monthly plan payments received in the month (those tied to a sale are already in the sale total)
        paid = await db.gestao_receivables.find({"plan_client_id": {"$ne": None}, "sale_id": {"$in": [None, ""]}, "status": "paid",
                                                 "paid_date": {"$gte": f"{month}-01", "$lte": f"{month}-31"}}, {"plan_client_id": 1, "amount_cents": 1}).to_list(20000)
        costs = (await db.settings.find_one({"_id": "gestao"}) or {}).get("plan_costs", {})
        plans = {c["_id"]: c.get("plan") or {} async for c in db.gestao_clients.find({"_id": {"$in": list({x["plan_client_id"] for x in paid})}}, {"plan": 1})}
        plan_rev = sum(x["amount_cents"] for x in paid)
        plan_cost = 0
        for x in paid:
            pl = plans.get(x["plan_client_id"], {})
            plan_cost += pl["total_cost_cents"] if pl.get("total_cost_cents") is not None else costs.get(pl.get("plan") or "Sem plano", 0)
        revenue, cost = sales_rev + plan_rev, sales_cost + plan_cost
        expenses = exp[0]["t"] if exp else 0
        return {"month": month, "revenue_cents": revenue, "cost_cents": cost, "gross_cents": revenue - cost, "expenses_cents": expenses,
                "sales_revenue_cents": sales_rev, "plan_revenue_cents": plan_rev, "plan_cost_cents": plan_cost, "plan_paid_count": len(paid),
                "net_cents": revenue - cost - expenses, "missing_cost": sum(1 for s in sales if s["cost_missing"]),
                "sales": [{k: s.get(k) for k in ("client_name", "sale_date", "total_cents", "cost_cents", "profit_cents", "cost_missing", "items")} | {"id": s["_id"]} for s in sales]}

    from gestao_plan import LIST_DEFAULTS
    ListKey = Literal["servers", "plans", "devices", "apps", "sources"]

    @r.get("/app-alerts")
    async def get_app_alerts():
        from gestao_plan import app_alerts
        return await app_alerts(3)

    @r.get("/lists")
    async def all_lists():
        return {k: await list_setting(f"list_{k}", v) for k, v in LIST_DEFAULTS.items()}

    @r.post("/lists/{key}")
    async def add_list_item(key: ListKey, body: NameIn):
        return await add_to_list(f"list_{key}", LIST_DEFAULTS[key], body.name)

    @r.put("/lists/{key}")
    async def rename_list_item(key: ListKey, body: RenameIn):
        return await rename_in_list(f"list_{key}", LIST_DEFAULTS[key], body.old, body.new)

    @r.delete("/lists/{key}/{name}")
    async def remove_list_item(key: ListKey, name: str):
        return await remove_from_list(f"list_{key}", LIST_DEFAULTS[key], name)

    CATS = list(EXPENSE_CATEGORIES)

    @r.get("/expenses/categories")
    async def expense_categories():
        return await list_setting("expense_cats", CATS)

    @r.post("/expenses/categories")
    async def add_category(body: NameIn):
        return await add_to_list("expense_cats", CATS, body.name)

    @r.put("/expenses/categories")
    async def rename_category(body: RenameIn):
        """Renames any category (including the default ones); expenses already saved follow the new name."""
        items = await rename_in_list("expense_cats", CATS, body.old, body.new)
        await db.gestao_expenses.update_many({"category": body.old}, {"$set": {"category": " ".join(body.new.split())}})
        return items

    @r.delete("/expenses/categories/{name}")
    async def remove_category(name: str):
        """Removes a category from the list; expenses already saved keep it."""
        return await remove_from_list("expense_cats", CATS, name)

    # ---------------- Payment methods ----------------
    @r.get("/payment-methods")
    async def payment_methods():
        return await list_setting("payment_methods", PAYMENT_METHODS)

    @r.post("/payment-methods")
    async def add_payment_method(body: NameIn):
        return await add_to_list("payment_methods", PAYMENT_METHODS, body.name)

    @r.put("/payment-methods")
    async def rename_payment_method(body: RenameIn):
        return await rename_in_list("payment_methods", PAYMENT_METHODS, body.old, body.new)

    @r.delete("/payment-methods/{name}")
    async def remove_payment_method(name: str):
        return await remove_from_list("payment_methods", PAYMENT_METHODS, name)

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
        await db.gestao_cash.create_index([("company_id", 1), ("status", 1)], unique=True, name="one_open_register_company", partialFilterExpression={"status": "open"})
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
        keys = ("sales_cents", "installments_cents", "expenses_cents", "supply_cents", "withdraw_cents", "expected_cents", "received_by_method", "received_cents")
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
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"reminders": {k: v.model_dump() for k, v in body.reminders.items() if k in REMINDER_KINDS},
                                                                  "pix_key": body.pix_key.strip(), "reminder_interval_s": body.interval_s, "updated_at": now_iso()}}, upsert=True)
        return await get_gsettings()

    @r.put("/settings/receipt")
    async def save_receipt_tpl(body: ReceiptTplIn):
        """Text of the payment receipt written in the chat after 'dar baixa'."""
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"receipt": body.model_dump(), "updated_at": now_iso()}}, upsert=True)
        return (await get_gsettings())["receipt"]

    @r.put("/settings/receipt-media")
    async def save_receipt_media(body: ReceiptMediaIn):
        """Photo/video saved to go with every payment receipt (null = none); the text stays as it is."""
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"receipt.media": body.media.model_dump() if body.media else None, "updated_at": now_iso()}}, upsert=True)
        return (await get_gsettings())["receipt"]

    @r.put("/custom-reminders")
    async def save_custom(body: CustomRemindersIn):
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"custom_reminders": [i.model_dump() for i in body.items], "updated_at": now_iso()}}, upsert=True)
        return {"items": [i.model_dump() for i in body.items]}

    @r.get("/custom-reminders")
    async def read_custom():
        return {"items": (await db.settings.find_one({"_id": "gestao"}) or {}).get("custom_reminders") or []}

    @r.get("/referral-settings")
    async def read_referral():
        return await referral_cfg()

    @r.put("/referral-settings")
    async def save_referral(body: ReferralIn):
        if body.enabled and not body.cents:
            raise HTTPException(400, "Informe o valor do desconto")
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"referral": body.model_dump(), "updated_at": now_iso()}}, upsert=True)
        return body.model_dump()

    @r.get("/clients/{cid}/referrals")
    async def client_referrals(cid: str):
        """Clients this one referred ("Indicado por" = their name, or the discount already credited to them)."""
        c = await _get(db.gestao_clients, cid, "Cliente")
        q = {"_id": {"$ne": cid}, "$or": [{"referral_credited.referrer_id": cid},
                                           {"info.referred_by": {"$regex": f"^\\s*{re.escape(c['name'].strip())}\\s*$", "$options": "i"}}]}
        docs = await db.gestao_clients.find(q, {"name": 1, "status": 1, "created_at": 1, "referral_credited": 1}).sort("created_at", -1).to_list(500)
        items = [{"id": d["_id"], "name": d.get("name", ""), "status": d.get("status", "active"), "created_at": d.get("created_at"),
                  "discount_cents": ((d.get("referral_credited") or {}).get("referrer_id") == cid and d["referral_credited"].get("cents")) or 0} for d in docs]
        return {"count": len(items), "items": items}

    @r.get("/referral-bonuses")
    async def list_bonuses():
        docs = await db.gestao_referral_bonus.find({}).sort([("status", -1), ("created_at", -1)]).to_list(200)
        return [{**{k: v for k, v in d.items() if k != "_id"}, "id": d["_id"]} for d in docs]

    @r.post("/referral-bonuses/{bid}/paid")
    async def bonus_paid(bid: str, user=Depends(approved_user)):
        from gestao import log_history, who
        b = await db.gestao_referral_bonus.find_one_and_update({"_id": bid, "status": "pending"}, {"$set": {
            "status": "paid", "paid_at": now_iso(), "paid_by_name": who(user)}})
        if not b:
            raise HTTPException(404, "Bônus não encontrado ou já pago")
        await log_history(b["client_id"], who(user), "Pix de bônus de indicação pago", [{"field": "Bônus", "old": "pendente", "new": f"pago · R$ {b['cents'] / 100:.2f}".replace(".", ",")}])
        return {"ok": True}

    @r.get("/plan-costs")
    async def read_plan_costs():
        return (await db.settings.find_one({"_id": "gestao"}) or {}).get("plan_costs", {})

    # ---------------- Galeria de mídias (fotos/vídeos reaproveitáveis nas cobranças) ----------------
    @r.get("/media")
    async def media_gallery():
        docs = await db.gestao_media.find({"hidden": {"$ne": True}}).sort("last_used_at", -1).to_list(60)
        return [{"id": d["_id"], **{k: d.get(k) for k in ("file_id", "kind", "filename", "content_type", "size", "label")}} for d in docs]

    @r.post("/media/{mid}/label")
    async def media_label(mid: str, body: MediaLabelIn):
        res = await db.gestao_media.update_one({"_id": mid}, {"$set": {"label": " ".join(body.label.split())}})
        if not res.matched_count:
            raise HTTPException(404, "Mídia não encontrada")
        return {"ok": True}

    @r.post("/media")
    async def media_keep(body: ReminderMediaIn):
        if not await db.files.find_one({"_id": body.file_id, "is_deleted": False}, {"_id": 1}):
            raise HTTPException(404, "Arquivo não encontrado")
        await db.gestao_media.update_one({"file_id": body.file_id}, {"$set": {**body.model_dump(), "hidden": False, "last_used_at": now_iso()},
                                                                    "$setOnInsert": {"_id": new_id(), "created_at": now_iso()}}, upsert=True)
        return {"ok": True}

    @r.post("/media/{mid}/hide")
    async def media_hide(mid: str):
        res = await db.gestao_media.update_one({"_id": mid}, {"$set": {"hidden": True}})
        if not res.matched_count:
            raise HTTPException(404, "Mídia não encontrada")
        return {"ok": True}

    @r.get("/due-overview")
    async def due_overview():
        return await due_overview_data()

    @r.get("/daily-summary")
    async def read_summary():
        return {"enabled": False, "time": "08:00", "phone": "", **((await db.settings.find_one({"_id": "gestao"}) or {}).get("daily_summary") or {})}

    @r.put("/daily-summary")
    async def save_summary(body: DailySummaryIn):
        if body.enabled and len(re.sub(r"\D", "", body.phone)) < 10:
            raise HTTPException(400, "Informe o seu WhatsApp com DDD")
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"daily_summary": body.model_dump(), "updated_at": now_iso()}}, upsert=True)
        return body.model_dump()

    @r.get("/plan-profit")
    async def plan_profit(month: str = Query("", pattern=r"^(\d{4}-\d{2})?$")):
        """Per plan, in the month: what was received from plan charges, its cost (client's total cost, else the plan's cost) and the profit."""
        m = month or today()[:7]
        costs = (await db.settings.find_one({"_id": "gestao"}) or {}).get("plan_costs", {})
        paid = await db.gestao_receivables.find({"plan_client_id": {"$ne": None}, "status": "paid", "paid_date": {"$gte": f"{m}-01", "$lte": f"{m}-31"}},
                                                {"plan_client_id": 1, "amount_cents": 1}).to_list(20000)
        ids = list({x["plan_client_id"] for x in paid})
        clients = {c["_id"]: c.get("plan") or {} async for c in db.gestao_clients.find({"_id": {"$in": ids}}, {"plan": 1})}
        rows: dict[str, dict] = {}

        def row(name):
            return rows.setdefault(name, {"plan": name, "received_cents": 0, "cost_cents": 0, "paid_count": 0, "active_clients": 0, "expected_cents": 0, "expected_cost_cents": 0})
        for x in paid:
            p = clients.get(x["plan_client_id"], {})
            name = p.get("plan") or "Sem plano"
            rw = row(name)
            rw["received_cents"] += x["amount_cents"]
            rw["paid_count"] += 1
            rw["cost_cents"] += p.get("total_cost_cents") or costs.get(name, 0)  # 0/vazio no cliente = usa o custo do plano
        async for c in db.gestao_clients.find({"plan.billing": True, "status": {"$ne": "cancelled"}}, {"plan": 1}):
            p = c.get("plan") or {}
            rw = row(p.get("plan") or "Sem plano")
            rw["active_clients"] += 1
            rw["expected_cents"] += p.get("value_cents") or 0
            rw["expected_cost_cents"] += p.get("total_cost_cents") or costs.get(p.get("plan") or "Sem plano", 0)
        out_rows = sorted(({**v, "profit_cents": v["received_cents"] - v["cost_cents"], "expected_profit_cents": v["expected_cents"] - v["expected_cost_cents"],
                            "has_cost": costs.get(v["plan"], 0) > 0} for v in rows.values()), key=lambda v: -v["received_cents"])
        tot = {k: sum(v[k] for v in out_rows) for k in ("received_cents", "cost_cents", "profit_cents", "expected_cents", "expected_profit_cents", "active_clients")}
        return {"month": m, "plans": out_rows, "total": tot}

    @r.put("/plan-costs")
    async def save_plan_costs(body: PlanCostsIn):
        """Merges per plan (never wipes the other plans' costs)."""
        costs = {k.strip()[:60]: max(0, v) for k, v in body.costs.items() if k.strip() and "." not in k and not k.startswith("$")}
        cur = (await db.settings.find_one({"_id": "gestao"}) or {}).get("plan_costs", {})
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"plan_costs": {**cur, **costs}}}, upsert=True)
        return {**cur, **costs}

    @r.get("/plan-prices")
    async def read_plan_prices():
        return (await db.settings.find_one({"_id": "gestao"}) or {}).get("plan_prices", {})

    @r.put("/plan-prices")
    async def save_plan_prices(body: PlanPricesIn):
        """Price of a plan by number of screens ("1", "2"...); merges per plan, 0 removes that screen count."""
        cur = (await db.settings.find_one({"_id": "gestao"}) or {}).get("plan_prices", {})
        for plan, by in body.prices.items():
            plan = plan.strip()[:60]
            if not plan or "." in plan or plan.startswith("$"):
                continue
            row = {**cur.get(plan, {}), **{str(int(k)): max(0, v) for k, v in by.items() if k.isdigit() and 1 <= int(k) <= 20}}
            cur[plan] = {k: v for k, v in row.items() if v > 0}
        cur = {k: v for k, v in cur.items() if v}
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"plan_prices": cur}}, upsert=True)
        return cur

    @r.get("/due-counts")
    async def due_counts(q: str = "", status: str = "active", plan: str = "", server: str = "", ctype: str = "", cell: str = ""):
        """How many clients each due-date chip would show, with the other filters applied."""
        from gestao import filter_clients
        keys = ["", "active", "overdue", "yesterday", "today", "tomorrow", "in2", "week", "combined"]
        return {k: len(await filter_clients(q, status, plan, server, k, ctype, cell)) for k in keys}

    @r.get("/promo-templates")
    async def promo_templates():
        return (await db.settings.find_one({"_id": "gestao"}) or {}).get("promo_templates", [])

    @r.post("/promo-templates")
    async def save_promo_template(body: PromoTemplateIn):
        """Saved promo (text + files) to reuse with one tap; same name replaces it."""
        cur = [t for t in await promo_templates() if t["name"].lower() != body.name.strip().lower()]
        if len(cur) >= 30:
            raise HTTPException(400, "Limite de 30 modelos: apague algum antes")
        tpl = {"id": new_id(), "name": body.name.strip(), "message": body.message, "files": [f.model_dump() for f in body.files], "created_at": now_iso()}
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"promo_templates": [tpl, *cur]}}, upsert=True)
        return tpl

    @r.delete("/promo-templates/{tid}")
    async def delete_promo_template(tid: str):
        await db.settings.update_one({"_id": "gestao"}, {"$pull": {"promo_templates": {"id": tid}}})
        return {"ok": True}

    @r.get("/send-log")
    async def send_log(status: Literal["all", "sent", "failed"] = "all"):
        """Automatic messages (reminders, bulk charges, receipts, summaries) with their current WhatsApp delivery state."""
        rows = await db.gestao_send_log.find({}).sort("at", -1).to_list(500)
        live = {m["_id"]: m.get("delivery") for m in await db.messages.find(
            {"_id": {"$in": [x["message_id"] for x in rows if x.get("message_id")]}}, {"delivery": 1}).to_list(500)}
        res = []
        for x in rows:
            d = live.get(x.get("message_id")) or x.get("delivery") or "failed"
            ok = d not in ("failed", "local")
            if status == "all" or (status == "sent") == ok:
                res.append({**{k: x.get(k) for k in ("kind", "client_id", "client_name", "phone", "conversation_id", "error", "at")}, "id": x["_id"], "delivery": d, "ok": ok})
        return res[:300]

    return r
