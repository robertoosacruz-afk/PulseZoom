"""Pulse Gestão: own customer base, products, sales and accounts receivable (money in cents)."""
import calendar
import re
import unicodedata
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field, field_validator

from core import db, new_id, now_iso

TZ = ZoneInfo("America/Sao_Paulo")
PAYMENTS = ("dinheiro", "pix", "cartao", "prazo", "assinatura", "outro")
INSTALLMENT_PAYMENTS = ("prazo", "assinatura")
DATE_RE = r"^\d{4}-\d{2}-\d{2}$"


def today() -> str:
    return datetime.now(TZ).date().isoformat()


def add_days(iso: str, n: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=n)).isoformat()


def add_months(iso: str, n: int, day: int | None = None) -> str:
    """Moves n months keeping `day` (or the date's own day), clamped to the month's last day."""
    d = date.fromisoformat(iso)
    y, m = divmod(d.month - 1 + n, 12)
    y, m = d.year + y, m + 1
    return date(y, m, min(day or d.day, calendar.monthrange(y, m)[1])).isoformat()


def method_code(label: str) -> str:
    """Maps a payment method name (incl. ones the team created) to the code used by cash/summary logic."""
    n = unicodedata.normalize("NFKD", label or "").encode("ascii", "ignore").decode().lower()
    for code, words in (("assinatura", ("assinat", "mensalid", "recorr")), ("pix", ("pix",)), ("cartao", ("cart", "credito", "debito")),
                        ("dinheiro", ("dinheiro", "especie")), ("prazo", ("parcel", "prazo", "crediario", "boleto", "fiado", "carne"))):
        if any(w in n for w in words):
            return code
    return "outro"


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


class ClientPlan(BaseModel):
    server: str = Field("", max_length=60)
    plan: str = Field("", max_length=60)
    value_cents: int | None = Field(None, ge=0, le=10**9)
    payment_method: str = Field("", max_length=40)
    screens: int | None = Field(None, ge=0, le=100)
    total_cost_cents: int | None = Field(None, ge=0, le=10**9)
    credits: str = Field("", max_length=30)
    pix: str = Field("", max_length=500)
    due_date: str | None = Field(None, pattern=DATE_RE)
    due_day: int | None = Field(None, ge=1, le=31)
    period_days: int | None = Field(None, ge=1, le=1000)  # e.g. quarterly + 1 free month = 120 days
    billing: bool = False


class DiscountIn(BaseModel):
    cents: int = Field(ge=0)  # 0 = remove
    note: str = Field("Indicação", max_length=120)
    when: Literal["now", "next"] = "now"  # this open monthly charge, or saved for the next one


class MuteIn(BaseModel):
    forever: bool = False
    until: str | None = Field(None, pattern=DATE_RE)  # both empty = receive messages again
    time: str | None = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class ClientInfo(BaseModel):
    source: str = Field("", max_length=60)
    referred_by: str = Field("", max_length=120)
    device: str = Field("", max_length=80)
    app: str = Field("", max_length=60)
    app_due: str | None = Field(None, pattern=DATE_RE)
    mac: str = Field("", max_length=40)
    device_key: str = Field("", max_length=80)
    m3u: str = Field("", max_length=1000)
    signup_date: str | None = Field(None, pattern=DATE_RE)
    client_type: Literal["P2P", "IPTV", "IPTV + P2P"] | None = None
    has_cell_point: bool | None = None
    no_messages: bool = False  # client asked not to receive automatic messages
    no_messages_until: str | None = Field(None, pattern=DATE_RE)  # ...or only until this date
    no_messages_until_time: str | None = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")  # ...and this time (empty = whole day)


class ClientIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field("", max_length=30)
    phone2: str = Field("", max_length=30)
    plan: ClientPlan = Field(default_factory=ClientPlan)
    info: ClientInfo = Field(default_factory=ClientInfo)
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
    cost_cents: int | None = Field(None, ge=0, le=10**10)
    active: bool = True
    photo_file_id: str | None = None


async def _product_doc(body: ProductIn) -> dict:
    doc = {**body.model_dump(exclude={"photo_file_id"}), "name": body.name.strip(), "photo": None}
    if body.photo_file_id:
        rec = await db.files.find_one({"_id": body.photo_file_id, "is_deleted": {"$ne": True}})
        if not rec or not str(rec.get("content_type", "")).startswith("image/"):
            raise HTTPException(400, "Foto do produto não encontrada")
        doc["photo"] = {"file_id": rec["_id"], "filename": rec["filename"], "content_type": rec["content_type"]}
    return doc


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
    payment_label: str = Field("", max_length=40)
    plan: list["PlanRow"] | None = Field(None, max_length=120)
    subscription: bool = False


class PlanRow(BaseModel):
    due_date: str = Field(pattern=DATE_RE)
    amount_cents: int = Field(ge=0, le=10**10)
    method: str = Field("", max_length=40)
    paid: bool = False


async def build_items(raw: list[SaleItem]) -> tuple[list[dict], int]:
    prods = {p["_id"]: p for p in await db.gestao_products.find({"_id": {"$in": [i.product_id for i in raw]}}).to_list(100)}
    if len(prods) != len({i.product_id for i in raw}):
        raise HTTPException(400, "Produto não encontrado")
    items = [{"product_id": i.product_id, "name": prods[i.product_id]["name"], "qty": i.qty, "unit_cents": i.unit_cents,
              "total_cents": i.qty * i.unit_cents, "unit_cost_cents": prods[i.product_id].get("cost_cents")} for i in raw]
    return items, sum(i["total_cents"] for i in items)


async def with_profit(docs: list[dict]) -> list[dict]:
    """Adds cost/profit to sales; lines saved before cost tracking use the product's current cost."""
    old = {i["product_id"] for d in docs for i in d.get("items", []) if i.get("unit_cost_cents") is None}
    costs = {p["_id"]: p.get("cost_cents") for p in await db.gestao_products.find({"_id": {"$in": list(old)}}, {"cost_cents": 1}).to_list(5000)} if old else {}
    for d in docs:
        cost, missing = 0, False
        for i in d.get("items", []):
            unit = i.get("unit_cost_cents")
            if unit is None:
                unit = costs.get(i["product_id"])
            if unit is None:
                missing = True
            else:
                cost += unit * i["qty"]
        d.update(cost_cents=cost, profit_cents=d["total_cents"] - cost, cost_missing=missing)
    return docs


SaleIn.model_rebuild()


class PayIn(BaseModel):
    paid_date: str = Field(pattern=DATE_RE)
    method: str = Field(min_length=1, max_length=40)


def receivable_doc(sale: dict, k: int, n: int, row: dict) -> dict:
    paid = row.get("paid")
    label = row.get("method") or sale.get("payment_label") or ""
    return {"_id": new_id(), "sale_id": sale["_id"], "client_id": sale["client_id"], "client_name": sale["client_name"],
            "number": k + 1, "of": n, "amount_cents": row["amount_cents"], "due_date": row["due_date"], "method_label": label,
            "status": "paid" if paid else "open", "created_at": now_iso(),
            **({"paid_date": row["due_date"] if row["due_date"] < today() else today(), "paid_method": method_code(label),
                "paid_method_label": label, "paid_at": now_iso()} if paid else {})}


async def filter_clients(q: str = "", status: str = "active", plan: str = "", server: str = "", due: str = "", ctype: str = "", cell: str = "") -> list[dict]:
    """Client list filters (search, status, plan, server, due date) — shared by the list and the bulk charge."""
    st = {} if status == "all" else {"status": "cancelled"} if status == "cancelled" else {"status": {"$ne": "cancelled"}}
    t = today()
    f = {**({"plan.plan": plan} if plan else {}), **({"plan.server": server} if server else {}),
         **({"info.client_type": ctype} if ctype else {}), **({"info.has_cell_point": cell == "yes"} if cell else {})}
    if due == "combined":  # months added together by a chat reschedule, still open
        f["plan.combined_stack.0"] = {"$exists": True}
    elif due:
        f["plan.due_date"] = {"week": {"$gte": t, "$lte": (date.fromisoformat(t) + timedelta(days=6)).isoformat()},
                              "today": t, "overdue": {"$lt": t, "$gt": ""}, "yesterday": add_days(t, -1), "tomorrow": add_days(t, 1),
                              "in2": add_days(t, 2), "active": {"$gte": t, "$type": "string"}}[due]
    return await db.gestao_clients.find({**search_q(q, ("name", "phone", "phone2", "document", "email")), **st, **f}).sort(
        [("plan.due_date", 1), ("name", 1)] if due else [("name", 1)]).to_list(5000)


async def provision_subscriptions() -> int:
    """Subscriptions bill monthly with no end: when fewer than 30 days of installments are left, the next 12 months are created."""
    added = 0
    limit = add_months(today(), 1)
    async for s in db.gestao_sales.find({"status": "active", "subscription.active": True}):
        last = await db.gestao_receivables.find_one({"sale_id": s["_id"], "status": {"$ne": "cancelled"}}, sort=[("due_date", -1)])
        if last and last["due_date"] > limit:
            continue
        base = last["due_date"] if last else s["sale_date"]
        day = s["subscription"].get("due_day")
        if not day:  # older subscriptions: the first installment's day is the fixed billing day
            first = await db.gestao_receivables.find_one({"sale_id": s["_id"]}, sort=[("number", 1)])
            day = int((first or {}).get("due_date", base)[8:])
        # claim this renewal: only one run can move the subscription past this last due date
        claim = await db.gestao_sales.update_one({"_id": s["_id"], "status": "active", "subscription.active": True,
                                                  "subscription.provisioned_from": {"$ne": base}},
                                                 {"$set": {"subscription.provisioned_from": base}})
        if not claim.modified_count:
            continue
        start = (last or {}).get("number", 0)
        monthly = (last or {}).get("amount_cents") or s["subscription"]["monthly_cents"]
        rows = [{"due_date": add_months(base, k + 1, day), "amount_cents": monthly, "method": s.get("payment_label")} for k in range(12)]
        docs = [receivable_doc(s, start + k, 0, r) for k, r in enumerate(rows)]
        try:
            await db.gestao_receivables.insert_many(docs)
        except Exception:  # release the claim so the next run renews again
            await db.gestao_sales.update_one({"_id": s["_id"], "subscription.provisioned_from": base}, {"$unset": {"subscription.provisioned_from": ""}})
            raise
        if not await db.gestao_sales.find_one({"_id": s["_id"], "status": "active"}, {"_id": 1}):  # cancelled meanwhile
            await db.gestao_receivables.update_many({"_id": {"$in": [d["_id"] for d in docs]}, "status": "open"}, {"$set": {"status": "cancelled"}})
            continue
        added += 12
    return added


async def copy_contact_types() -> int:
    """Idempotent: client type / cell point saved in the old chat "Cadastro" fill the Gestão client of the same phone and company."""
    n = 0
    async for c in db.contacts.find({"phone_key": {"$ne": None}, "$or": [{"client_type": {"$ne": None}}, {"has_cell_point": {"$ne": None}}]}):
        q = {"company_id": c.get("company_id", "company_1"), "$or": [{"phone_key": c["phone_key"]}, {"phone2_key": c["phone_key"]}]}
        for k, field in (("client_type", "info.client_type"), ("has_cell_point", "info.has_cell_point")):
            if c.get(k) is not None:
                n += (await db.gestao_clients.update_many({**q, field: None}, {"$set": {field: c[k]}})).modified_count
    return n


DATE_ONLY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def now_hm() -> str:
    return datetime.now(TZ).strftime("%H:%M")


def muted(info: dict | None) -> bool:
    """Client asked not to receive messages: for good, or until a date (and time)."""
    i = info or {}
    if i.get("no_messages"):
        return True
    until, t = i.get("no_messages_until"), today()
    return bool(until) and (until > t or (until == t and (not i.get("no_messages_until_time") or now_hm() < i["no_messages_until_time"])))


LABELS = {"name": "Nome", "phone": "Telefone", "phone2": "Telefone 2", "document": "CPF/CNPJ", "email": "E-mail", "birth_date": "Nascimento",
          "notes": "Observações", "plan.server": "Servidor", "plan.plan": "Plano", "plan.value_cents": "Valor do plano",
          "plan.payment_method": "Pagamento", "plan.screens": "Telas", "plan.total_cost_cents": "Custo", "plan.credits": "Créditos",
          "plan.pix": "Pix", "plan.due_date": "Vencimento", "plan.period_days": "Dias do plano", "plan.billing": "Cobrança mensal",
          "info.source": "Captação", "info.referred_by": "Indicado por", "info.device": "Dispositivo", "info.app": "Aplicativo",
          "info.app_due": "Vencimento do app", "info.mac": "MAC", "info.device_key": "Device key", "info.client_type": "Tipo de cliente",
          "info.has_cell_point": "Ponto celular", "info.no_messages": "Não receber mensagens", "info.no_messages_until": "Sem mensagens até",
          "info.no_messages_until_time": "Sem mensagens até (hora)", "info.signup_date": "Data de cadastro"}
SKIP = {"plan.due_day", "phone_key", "phone2_key", "document_key"}


def _flat(d: dict, pre: str = "") -> dict:
    out_: dict = {}
    for k, v in (d or {}).items():
        if isinstance(v, dict) and k in ("plan", "info", "address"):
            out_.update(_flat(v, f"{k}."))
        else:
            out_[pre + k] = v
    return out_


def fmt_val(k: str, v) -> str:
    if v in (None, "", []):
        return "—"
    if isinstance(v, bool):
        return "Sim" if v else "Não"
    if k.endswith("_cents") and isinstance(v, int):
        return f"R$ {v / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    if isinstance(v, str) and DATE_ONLY.match(v):
        return f"{v[8:10]}/{v[5:7]}/{v[:4]}"
    return str(v)


def diff_client(old: dict, new: dict) -> list[dict]:
    a, b = _flat(old), _flat(new)
    keys = [k for k in b if k not in SKIP and (k in LABELS or k.startswith("address."))]
    return [{"field": LABELS.get(k, "Endereço · " + k.split(".", 1)[-1]), "old": fmt_val(k, a.get(k)), "new": fmt_val(k, b.get(k))}
            for k in keys if fmt_val(k, a.get(k)) != fmt_val(k, b.get(k))]


async def log_history(cid: str, by: str, action: str, changes: list[dict] | None = None) -> None:
    await db.gestao_client_history.insert_one({"_id": new_id(), "client_id": cid, "at": now_iso(), "by_name": by,
                                               "action": action, "changes": changes or []})


DATE_RX = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def who(user: dict) -> str:
    return user.get("name") or user.get("email") or "Equipe"


def edited(user: dict) -> dict:
    return {"updated_at": now_iso(), "updated_by_name": who(user)}


async def _get(coll, _id: str, what: str) -> dict:
    d = await coll.find_one({"_id": _id})
    if not d:
        raise HTTPException(404, f"{what} não encontrado")
    return d


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/api/gestao", dependencies=[Depends(approved_user)])

    # ---------------- Clients ----------------
    @r.get("/clients/export")
    async def export_clients(q: str = "", status: Literal["active", "cancelled", "all"] = "all", plan: str = "", server: str = "",
                             due: Literal["", "week", "today", "overdue", "yesterday", "tomorrow", "in2", "active", "combined"] = "",
                             ctype: Literal["", "P2P", "IPTV", "IPTV + P2P"] = "", cell: Literal["", "yes", "no"] = ""):
        """Excel spreadsheet (.xlsx) of the clients in the current filter, one field per column; same columns the import understands."""
        import io
        from datetime import date
        from fastapi.responses import Response
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter
        M, D, N, T = "money", "date", "int", "text"
        cols = [("Nome", "name", 30, T), ("Telefone", "phone", 18, T), ("Telefone 2", "phone2", 18, T), ("CPF/CNPJ", "document", 20, T),
                ("E-mail", "email", 28, T), ("Nascimento", "birth_date", 13, D),
                ("Plano", "plan.plan", 16, T), ("Valor", "plan.value_cents", 12, M), ("Vencimento", "plan.due_date", 13, D), ("Dia do vencimento", "plan.due_day", 10, N),
                ("Dias do plano", "plan.period_days", 10, N), ("Forma de pagamento", "plan.payment_method", 18, T), ("Servidor", "plan.server", 16, T),
                ("Telas", "plan.screens", 8, N), ("Custo total", "plan.total_cost_cents", 12, M), ("Créditos", "plan.credits", 10, T), ("Pix", "plan.pix", 22, T),
                ("Tipo de cliente", "info.client_type", 15, T), ("Ponto celular", "info.has_cell_point", 13, T), ("Origem", "info.source", 16, T),
                ("Indicado por", "info.referred_by", 22, T), ("Aplicativo", "info.app", 16, T), ("Vencimento do aplicativo", "info.app_due", 13, D),
                ("Dispositivo", "info.device", 16, T), ("MAC", "info.mac", 20, T), ("Chave do dispositivo", "info.device_key", 20, T), ("Lista M3U", "info.m3u", 30, T),
                ("Data de cadastro", "info.signup_date", 13, D), ("Rua", "address.street", 28, T), ("Número", "address.number", 9, T),
                ("Bairro", "address.district", 18, T), ("Cidade", "address.city", 18, T), ("UF", "address.state", 5, T), ("CEP", "address.zip", 11, T),
                ("Observações", "notes", 40, T), ("Situação", "status", 11, T)]
        fmt = {M: 'R$ #,##0.00', D: "DD/MM/YYYY", T: "@"}
        wb = Workbook()
        ws = wb.active
        ws.title = "Clientes"
        ws.append([c for c, _, _, _ in cols])
        for i, (_, _, width, _) in enumerate(cols, 1):
            hc = ws.cell(row=1, column=i)
            hc.font, hc.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="0F766E")
            hc.alignment = Alignment(vertical="center", wrap_text=True)
            ws.column_dimensions[get_column_letter(i)].width = width
        for d in await filter_clients(q, status, plan, server, due, ctype, cell):
            f = _flat(d)
            row = []
            for _, k, _, kind in cols:
                v = f.get(k)
                if k == "status":
                    v = "Cancelado" if v == "cancelled" else "Ativo"
                elif kind == M:
                    v = v / 100 if isinstance(v, (int, float)) else None
                elif kind == D:
                    v = date.fromisoformat(v) if isinstance(v, str) and DATE_RX.match(v) else None
                elif kind == N:
                    v = v if isinstance(v, int) else None
                else:
                    v = "" if v is None or v == "" else fmt_val(k, v).replace("—", "")
                row.append(v)
            ws.append(row)
            n = ws.max_row
            for i, (_, _, _, kind) in enumerate(cols, 1):
                if kind in fmt:
                    ws.cell(row=n, column=i).number_format = fmt[kind]
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        buf = io.BytesIO()
        wb.save(buf)
        name = f"clientes-{today()}.xlsx"
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})

    @r.get("/clients")
    async def list_clients(q: str = "", status: Literal["active", "cancelled", "all"] = "active", plan: str = "", server: str = "",
                           due: Literal["", "week", "today", "overdue", "yesterday", "tomorrow", "in2", "active", "combined"] = "", ctype: Literal["", "P2P", "IPTV", "IPTV + P2P"] = "",
                           cell: Literal["", "yes", "no"] = ""):
        return [out(d) for d in await filter_clients(q, status, plan, server, due, ctype, cell)]

    @r.post("/clients/{cid}/cancel")
    async def cancel_client(cid: str, user=Depends(approved_user)):
        """Cancels the registration without deleting it: history stays, it leaves the client count and the sale picker."""
        await _get(db.gestao_clients, cid, "Cliente")
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {"status": "cancelled", "cancelled_at": now_iso(), "cancelled_by_name": who(user), **edited(user)}})
        await log_history(cid, who(user), "Cadastro cancelado")
        from gestao_plan import sync_plan_charge
        await sync_plan_charge(cid)
        return {"ok": True}

    @r.post("/clients/{cid}/reactivate")
    async def reactivate_client(cid: str, user=Depends(approved_user)):
        await _get(db.gestao_clients, cid, "Cliente")
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {"status": "active", **edited(user)}, "$unset": {"cancelled_at": "", "cancelled_by_name": ""}})
        await log_history(cid, who(user), "Cadastro reativado")
        from gestao_plan import sync_plan_charge
        await sync_plan_charge(cid)
        return {"ok": True}

    @r.post("/clients")
    async def create_client(body: ClientIn, user=Depends(approved_user)):
        from gestao_import import client_keys
        from gestao_plan import sync_plan_charge
        if body.plan.due_date:
            body.plan.due_day = int(body.plan.due_date[8:])
        doc = {"_id": new_id(), **body.model_dump(), "created_at": now_iso(), "created_by_name": who(user), **client_keys(body.document, body.phone),
               "phone2_key": client_keys("", body.phone2)["phone_key"]}
        await db.gestao_clients.insert_one(doc)
        await log_history(doc["_id"], who(user), "Cadastro criado")
        await sync_plan_charge(doc["_id"])
        from gestao_plan import notify_client_chats
        await notify_client_chats(doc["_id"])  # the chat with this number shows the due date right away
        if body.info.referred_by.strip():
            from gestao_plan import credit_referrer
            await credit_referrer(doc["_id"], on_signup=True)
        return out(doc)

    @r.put("/clients/{cid}")
    async def update_client(cid: str, body: ClientIn, loaded_due: str | None = None, user=Depends(approved_user)):
        c = await _get(db.gestao_clients, cid, "Cliente")
        from gestao_import import client_keys
        from gestao_plan import sync_plan_charge
        old = c.get("plan") or {}
        undone = None
        if body.plan.due_date and old.get("due_date") and body.plan.due_date != old["due_date"] and (paid := await db.gestao_receivables.find_one(
                {"plan_client_id": cid, "status": "paid", "due_date": body.plan.due_date})):
            if loaded_due is not None and loaded_due != old["due_date"]:
                body.plan.due_date = old["due_date"]  # form opened before a payment moved the due date: keep the newer one
            else:  # the owner moved the due date back on purpose: that baixa was a mistake, undo it
                await db.gestao_receivables.update_one({"_id": paid["_id"], "status": "paid"}, {"$set": {
                    "status": "cancelled", "cancelled_at": now_iso(), "undone_payment": True, "undone_by": who(user)}})
                undone = paid
        # the billing day only changes when the owner picks a new due date
        body.plan.due_day = (old.get("due_day") if body.plan.due_date == old.get("due_date") and old.get("due_day") else None) or (
            int(body.plan.due_date[8:]) if body.plan.due_date else None)
        changes = diff_client(c, body.model_dump())
        new = body.model_dump()
        if old.get("combined_stack") and body.plan.due_date == old.get("due_date"):  # months added by a reschedule stay together
            new["plan"]["combined_stack"] = old["combined_stack"]
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {**new, **edited(user), **client_keys(body.document, body.phone),
                                                               "phone2_key": client_keys("", body.phone2)["phone_key"]}})
        if changes:
            await log_history(cid, who(user), "Ficha editada", changes)
        if undone:
            await log_history(cid, who(user), "Baixa desfeita", [{"field": "Mensalidade", "old": f"paga, vence {fmt_val('d', undone['due_date'])}",
                                                                  "new": "em aberto de novo"}])
        await db.gestao_sales.update_many({"client_id": cid}, {"$set": {"client_name": body.name}})
        await db.gestao_receivables.update_many({"client_id": cid}, {"$set": {"client_name": body.name}})
        await sync_plan_charge(cid)
        from gestao_plan import notify_client_chats, credit_referrer
        await notify_client_chats(cid)
        if body.info.referred_by.strip() and body.info.referred_by.strip() != ((c.get("info") or {}).get("referred_by") or "").strip():
            await credit_referrer(cid, on_signup=True)  # "Indicado por" filled in now: the referrer gets the discount
        return out(await db.gestao_clients.find_one({"_id": cid}))

    @r.get("/clients/{cid}")
    async def client_detail(cid: str):
        c = await _get(db.gestao_clients, cid, "Cliente")
        sales = await db.gestao_sales.find({"client_id": cid}).sort("created_at", -1).to_list(500)
        owed = await db.gestao_receivables.find({"client_id": cid, "status": "open"}).to_list(2000)
        charge = next((x for x in owed if x.get("plan_client_id") == cid), None)
        hist = await db.gestao_client_history.find({"client_id": cid}).sort("at", -1).to_list(100)
        paid = await db.gestao_receivables.find({"client_id": cid, "status": "paid"}).sort("paid_at", -1).to_list(5)
        return {**out(c), "sales": [out(s) for s in sales], "owed_cents": sum(x["amount_cents"] for x in owed), "paid_recent": [out(x) for x in paid],
                "plan_charge": out(charge) if charge else None, "history": [out(h) for h in hist]}

    @r.post("/clients/{cid}/discount")
    async def plan_discount(cid: str, body: DiscountIn, user=Depends(approved_user)):
        from gestao_plan import set_discount
        c = await _get(db.gestao_clients, cid, "Cliente")
        value = (c.get("plan") or {}).get("value_cents") or 0
        note = body.note.strip() or "Desconto"
        if body.when == "next":
            if body.cents and body.cents >= value:
                raise HTTPException(400, "O desconto precisa ser menor que o valor do plano")
            await db.gestao_clients.update_one({"_id": cid}, {"$set": {"discount_next": {"cents": body.cents, "note": note, "by_name": who(user), "at": now_iso()}}}
                                               if body.cents else {"$unset": {"discount_next": ""}})
            what = f"Desconto salvo para a próxima mensalidade ({note})" if body.cents else "Desconto da próxima mensalidade removido"
        else:
            ch = await db.gestao_receivables.find_one({"plan_client_id": cid, "status": "open"})
            if not ch:
                raise HTTPException(400, "Não há mensalidade em aberto. Use \"Na próxima mensalidade\".")
            base = ch["amount_cents"] + (ch.get("discount_cents") or 0)
            if body.cents >= base:
                raise HTTPException(400, "O desconto precisa ser menor que o valor da mensalidade")
            await set_discount(ch["_id"], base, body.cents, note, who(user))
            what = f"Desconto nesta mensalidade ({note})" if body.cents else "Desconto da mensalidade removido"
        await log_history(cid, who(user), what, [{"field": "Desconto", "old": "—", "new": fmt_val("x_cents", body.cents)}] if body.cents else [])
        return {"ok": True}

    @r.post("/clients/{cid}/mute")
    async def mute_client(cid: str, body: MuteIn, user=Depends(approved_user)):
        """Stop / resume automatic messages (from the chat), same fields as the ficha's "não receber mensagens"."""
        c = await _get(db.gestao_clients, cid, "Cliente")
        if body.until and body.until < today():
            raise HTTPException(400, "Escolha uma data a partir de hoje")
        new = {"no_messages": body.forever, "no_messages_until": None if body.forever else body.until,
               "no_messages_until_time": None if body.forever or not body.until else body.time}
        info = {**(c.get("info") or {}), **new}
        changes = diff_client({"info": c.get("info") or {}}, {"info": info})
        await db.gestao_clients.update_one({"_id": cid}, {"$set": {**{f"info.{k}": v for k, v in new.items()}, **edited(user)}})
        if changes:
            await log_history(cid, who(user), "Mensagens automáticas (pelo chat)", changes)
        from gestao_plan import notify_client_chats
        await notify_client_chats(cid)
        return {"info": info, "muted": muted(info)}

    @r.delete("/clients/{cid}")
    async def delete_client(cid: str):
        if await db.gestao_sales.count_documents({"client_id": cid, "status": "active"}):
            raise HTTPException(409, "Este cliente tem vendas. Cancele as vendas antes de excluir.")
        # plan charges and imported installments (no active sale) would otherwise stay "a receber" forever
        await db.gestao_receivables.update_many({"client_id": cid, "status": "open"}, {"$set": {"status": "cancelled", "cancelled_at": now_iso()}})
        await db.gestao_clients.delete_one({"_id": cid})
        await db.gestao_client_history.delete_many({"client_id": cid})
        return {"ok": True}

    # ---------------- Products ----------------
    @r.get("/products")
    async def list_products(q: str = ""):
        docs = await db.gestao_products.find(search_q(q, ("name", "code"))).sort("name", 1).to_list(2000)
        return [out(d) for d in docs]

    @r.post("/products")
    async def create_product(body: ProductIn, user=Depends(approved_user)):
        doc = {"_id": new_id(), **(await _product_doc(body)), "created_at": now_iso(), "created_by_name": who(user)}
        await db.gestao_products.insert_one(doc)
        return out(doc)

    @r.put("/products/{pid}")
    async def update_product(pid: str, body: ProductIn, user=Depends(approved_user)):
        await _get(db.gestao_products, pid, "Produto")
        await db.gestao_products.update_one({"_id": pid}, {"$set": {**(await _product_doc(body)), **edited(user)}})
        return out(await db.gestao_products.find_one({"_id": pid}))

    @r.post("/products/photo")
    async def product_photo(file: UploadFile = File(...), user=Depends(approved_user)):
        from storage import save_file
        if not (file.content_type or "").startswith("image/"):
            raise HTTPException(400, "Envie uma imagem (JPG, PNG ou WEBP)")
        raw = await file.read(10 * 1024 * 1024 + 1)
        if len(raw) > 10 * 1024 * 1024:
            raise HTTPException(413, "Foto maior que 10 MB")
        att = await save_file(raw, file.filename or "produto.jpg", file.content_type, uploaded_by=str(user["_id"]))
        return {"file_id": att["file_id"], "filename": att["filename"], "content_type": att["content_type"]}

    @r.get("/by-phone")
    async def by_phone(phone: str, client_id: str = ""):
        """Gestão summary for the chat: matches the conversation's number with a Gestão client (several may share a number)."""
        from gestao_import import client_keys
        key = client_keys("", phone)["phone_key"]
        found = await db.gestao_clients.find({"$or": [{"phone_key": key}, {"phone2_key": key}]}).sort("name", 1).to_list(10) if key else []
        if not found:
            return None
        c = next((x for x in found if x["_id"] == client_id), found[0])
        t = today()
        open_recs = await db.gestao_receivables.find({"client_id": c["_id"], "status": "open"}).sort("due_date", 1).to_list(500)
        charge = next((x for x in open_recs if x.get("plan_client_id") == c["_id"]), None)
        sales = await db.gestao_sales.find({"client_id": c["_id"]}).sort("sale_date", -1).to_list(5)
        return {"client": out(c), "owed_cents": sum(x["amount_cents"] for x in open_recs),
                "overdue_cents": sum(x["amount_cents"] for x in open_recs if x["due_date"] < t),
                "open": [out(x) for x in open_recs[:6]], "open_count": len(open_recs),
                "matches": [{"id": x["_id"], "name": x["name"]} for x in found], "plan_charge": out(charge) if charge else None,
                "sales": [out(x) for x in sales], "sales_count": await db.gestao_sales.count_documents({"client_id": c["_id"], "status": "active"})}

    @r.delete("/products/{pid}")
    async def delete_product(pid: str):
        await db.gestao_products.delete_one({"_id": pid})
        return {"ok": True}

    # ---------------- Sales ----------------
    @r.get("/sales")
    async def list_sales(month: str = ""):
        q = {"sale_date": {"$regex": f"^{re.escape(month)}"}} if month else {}
        docs = await db.gestao_sales.find(q).sort([("sale_date", -1), ("created_at", -1)]).to_list(2000)
        return [out(d) for d in await with_profit(docs)]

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

    async def _build_sale(body: SaleIn, client_id: str, sid: str) -> tuple[dict, list[dict]]:
        client = await _get(db.gestao_clients, client_id, "Cliente")
        if client.get("status") == "cancelled":
            raise HTTPException(400, "Este cliente está com o cadastro cancelado. Reative-o para vender.")
        items, subtotal = await build_items(body.items)
        if body.discount_cents > subtotal:
            raise HTTPException(400, "O desconto é maior que o valor da venda")
        total = subtotal - body.discount_cents
        plan = [p.model_dump() for p in body.plan] if body.plan else None
        payment = body.payment
        if plan:
            payment = "assinatura" if body.subscription else "prazo"
            if not body.subscription and sum(p["amount_cents"] for p in plan) != total:
                raise HTTPException(400, "A soma das parcelas precisa ser igual ao total da venda")
        prazo = payment == "prazo" and not plan
        if prazo and not body.first_due:
            raise HTTPException(400, "Informe o primeiro vencimento")
        n = len(plan) if plan else body.installments if prazo else 1
        sale = {"_id": sid, "client_id": client["_id"], "client_name": client["name"], "items": items,
                "subtotal_cents": subtotal, "discount_cents": body.discount_cents, "total_cents": total,
                "payment_label": body.payment_label.strip(),
                **({"subscription": {"active": True, "monthly_cents": total, "due_day": int(plan[0]["due_date"][8:])}} if plan and body.subscription else {}),
                "payment": payment, "installments": n, "first_due": plan[0]["due_date"] if plan else body.first_due if prazo else None,
                "sale_date": body.sale_date or today(), "status": "active"}
        recs = []
        if plan:
            recs = [receivable_doc(sale, k, 0 if body.subscription else n, row) for k, row in enumerate(plan)]
        if prazo:
            base, rest = divmod(total, n)
            recs = [{"_id": new_id(), "sale_id": sid, "client_id": client["_id"], "client_name": client["name"],
                     "number": k + 1, "of": n, "amount_cents": base + (rest if k == 0 else 0),
                     "due_date": add_months(body.first_due, k), "status": "open", "created_at": now_iso()} for k in range(n)]
        return sale, recs

    async def _insert_sale(body: SaleIn, user: dict, quote: dict | None) -> dict:
        sid = new_id()
        sale, recs = await _build_sale(body, quote["client_id"] if quote else body.client_id, sid)
        sale.update(created_by=user["_id"], created_by_name=user.get("name") or user.get("email"), created_at=now_iso(), quote_id=body.quote_id)
        await db.gestao_sales.insert_one(sale)
        if body.quote_id:
            await db.gestao_quotes.update_one({"_id": body.quote_id}, {"$set": {"status": "approved", "sale_id": sid, "approved_at": now_iso()}})
        if recs:
            await db.gestao_receivables.insert_many(recs)
        from gestao_plan import sync_plan_charge
        await sync_plan_charge(sale["client_id"])
        return out(sale)

    @r.get("/sales/{sid}")
    async def get_sale(sid: str):
        s = await _get(db.gestao_sales, sid, "Venda")
        recs = await db.gestao_receivables.find({"sale_id": sid, "status": {"$ne": "cancelled"}}).sort([("due_date", 1), ("number", 1)]).to_list(500)
        return {**out(s), "receivables": [out(x) for x in recs]}

    @r.put("/sales/{sid}")
    async def update_sale(sid: str, body: SaleIn, user=Depends(approved_user)):
        old = await _get(db.gestao_sales, sid, "Venda")
        if old["status"] != "active":
            raise HTTPException(400, "Venda cancelada não pode ser editada")
        sale, recs = await _build_sale(body, body.client_id, sid)
        prev = {x["due_date"]: x for x in await db.gestao_receivables.find({"sale_id": sid, "status": "paid"}).to_list(500)}
        for x in recs:  # installments already paid keep their real payment date, method and receipt
            p = prev.pop(x["due_date"], None) if x["status"] == "paid" else None
            if p:
                x.update({k: v for k, v in p.items() if k.startswith(("paid_", "receipt_")) or k in ("cash_id", "plan_client_id", "plan_label", "merged_from")})
        keep = {k: old[k] for k in ("created_by", "created_by_name", "created_at", "quote_id", "receipt_sent_at", "company_id") if k in old}
        await db.gestao_sales.replace_one({"_id": sid}, {**sale, **keep, **edited(user)})
        await db.gestao_receivables.delete_many({"sale_id": sid})
        if recs:
            await db.gestao_receivables.insert_many(recs)
        from gestao_plan import sync_plan_charge
        for cid in {old["client_id"], sale["client_id"]}:
            await sync_plan_charge(cid)
        return out(await db.gestao_sales.find_one({"_id": sid}))

    @r.delete("/sales/{sid}")
    async def delete_sale(sid: str):
        s = await _get(db.gestao_sales, sid, "Venda")
        await db.gestao_receivables.delete_many({"sale_id": sid})
        await db.gestao_sales.delete_one({"_id": sid})
        from gestao_plan import sync_plan_charge
        await sync_plan_charge(s["client_id"])
        if s.get("quote_id"):  # the quote can become a sale again
            await db.gestao_quotes.update_one({"_id": s["quote_id"], "sale_id": sid}, {"$set": {"status": "open"}, "$unset": {"sale_id": "", "approved_at": ""}})
        return {"ok": True}

    @r.post("/sales/{sid}/cancel")
    async def cancel_sale(sid: str, user=Depends(approved_user)):
        s = await _get(db.gestao_sales, sid, "Venda")
        if s["status"] != "active":
            raise HTTPException(400, "Venda já cancelada")
        await db.gestao_sales.update_one({"_id": sid}, {"$set": {"status": "cancelled", "cancelled_at": now_iso(), "cancelled_by_name": who(user),
                                                                   **({"subscription.active": False} if s.get("subscription") else {})}})
        await db.gestao_receivables.update_many({"sale_id": sid, "status": "open"}, {"$set": {"status": "cancelled"}})
        from gestao_plan import sync_plan_charge
        await sync_plan_charge(s["client_id"])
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
    async def pay(rid: str, body: PayIn, user=Depends(approved_user)):
        res = await db.gestao_receivables.update_one({"_id": rid, "status": "open"}, {"$set": {
            "status": "paid", "paid_date": body.paid_date, "paid_method": method_code(body.method) if body.method not in PAYMENTS else body.method,
            "paid_method_label": body.method, "paid_at": now_iso(), "paid_by_name": who(user)}})
        if not res.modified_count:
            raise HTTPException(404, "Parcela não encontrada ou já paga")
        rec = await db.gestao_receivables.find_one({"_id": rid})
        if rec.get("client_id"):
            what = f"Parcela {rec['number']}/{rec['of']}" if rec.get("of") else f"Mensalidade {rec.get('number', '')}".strip()
            await log_history(rec["client_id"], who(user), "Baixa", [{"field": what, "old": f"vence {fmt_val('d', rec['due_date'])}",
                                                                       "new": f"paga {fmt_val('d', body.paid_date)} · {body.method} · {fmt_val('amount_cents', rec['amount_cents'])}"}])
        from gestao_plan import on_charge_paid
        await on_charge_paid(rec)
        return out(rec)

    @r.post("/receivables/{rid}/undo")
    async def undo_pay(rid: str, user=Depends(approved_user)):
        """Desfaz uma baixa feita por engano: a parcela volta a ficar em aberto e, se for mensalidade, o vencimento volta junto."""
        rec = await db.gestao_receivables.find_one({"_id": rid, "status": "paid"})
        if not rec:
            raise HTTPException(404, "Parcela não encontrada ou não está paga")
        cid = rec.get("plan_client_id")
        if cid:
            cur = await db.gestao_receivables.find_one({"plan_client_id": cid, "status": "open"})
            if cur and cur.get("sale_id"):
                await db.gestao_receivables.update_one({"_id": cur["_id"]}, {"$set": {"plan_client_id": None}})
            elif cur:
                await db.gestao_receivables.update_one({"_id": cur["_id"]}, {"$set": {"status": "cancelled", "cancelled_at": now_iso(), "replaced_by_undo": rid}})
        await db.gestao_receivables.update_one({"_id": rid}, {"$set": {"status": "open", "undone_by_name": who(user), "undone_at": now_iso()},
                                                              "$unset": {"paid_date": "", "paid_method": "", "paid_method_label": "", "paid_at": "", "paid_by_name": "", "proof": ""}})
        if (rec.get("proof") or {}).get("file_id"):
            from storage import drop_file
            await drop_file(rec["proof"]["file_id"])
        if cid:
            await db.gestao_clients.update_one({"_id": cid}, {"$set": {"plan.due_date": rec["due_date"], "plan.due_day": int(rec["due_date"][8:])}})
            from gestao_plan import notify_client_chats
            await notify_client_chats(cid)
        if rec.get("client_id"):
            what = f"Parcela {rec['number']}/{rec['of']}" if rec.get("of") else f"Mensalidade {rec.get('number', '')}".strip()
            await log_history(rec["client_id"], who(user), "Baixa desfeita", [{"field": what, "old": f"paga {fmt_val('d', rec.get('paid_date'))}",
                                                                               "new": f"em aberto, vence {fmt_val('d', rec['due_date'])}"}])
        return out(await db.gestao_receivables.find_one({"_id": rid}))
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
        plans = {a["_id"]: a["t"] for a in await db.gestao_receivables.aggregate([
            {"$match": {"status": "paid", "plan_client_id": {"$type": "string"}, "paid_date": {"$gte": f"{months[0]}-01"}}},
            {"$group": {"_id": {"$substr": ["$paid_date", 0, 7]}, "t": {"$sum": "$amount_cents"}}}]).to_list(24)}
        # clients cancelled in the month (their plan value is what is lost each month)
        lost = {a["_id"]: (a["t"], a["n"]) for a in await db.gestao_clients.aggregate([
            {"$match": {"status": "cancelled", "cancelled_at": {"$gte": f"{months[0]}-01"}}},
            {"$group": {"_id": {"$dateToString": {"format": "%Y-%m", "date": {"$dateFromString": {"dateString": "$cancelled_at"}}, "timezone": "America/Sao_Paulo"}}, "t": {"$sum": {"$ifNull": ["$plan.value_cents", 0]}}, "n": {"$sum": 1}}}]).to_list(24)}
        new_clients = {a["_id"]: a["n"] for a in await db.gestao_clients.aggregate([
            {"$match": {"created_at": {"$gte": f"{months[0]}-01"}, "import_id": None}},  # imported backups are not new clients
            {"$group": {"_id": {"$dateToString": {"format": "%Y-%m", "date": {"$dateFromString": {"dateString": "$created_at"}}, "timezone": "America/Sao_Paulo"}}, "n": {"$sum": 1}}}]).to_list(24)}
        open_recs = await db.gestao_receivables.find({"status": "open"}, {"amount_cents": 1, "due_date": 1}).to_list(10000)
        paid = await db.gestao_receivables.aggregate([
            {"$match": {"status": "paid", "paid_date": {"$regex": f"^{month}"}}},
            {"$group": {"_id": None, "t": {"$sum": "$amount_cents"}}}]).to_list(1)
        cash = await db.gestao_sales.aggregate([
            {"$match": {"status": "active", "payment": {"$nin": list(INSTALLMENT_PAYMENTS)}, "sale_date": {"$regex": f"^{month}"}}},
            {"$group": {"_id": None, "t": {"$sum": "$total_cents"}}}]).to_list(1)
        exp = await db.gestao_expenses.aggregate([
            {"$match": {"date": {"$regex": f"^{month}"}}}, {"$group": {"_id": None, "t": {"$sum": "$amount_cents"}}}]).to_list(1)
        expenses = exp[0]["t"] if exp else 0
        month_sales = await with_profit(await db.gestao_sales.find({"status": "active", "sale_date": {"$regex": f"^{month}"}}, {"items": 1, "total_cents": 1}).to_list(5000))
        cogs = sum(x["cost_cents"] for x in month_sales)  # same "lucro real" as the Despesas e lucro page
        return {
            "expenses_month_cents": expenses, "profit_month_cents": by_month.get(month, 0) - cogs - expenses,
            "quotes_open": await db.gestao_quotes.count_documents({"status": "open"}),
            "cash_open": bool(await db.gestao_cash.find_one({"status": "open"}, {"_id": 1})),
            "month": month, "month_total_cents": by_month.get(month, 0),
            "month_sales": await db.gestao_sales.count_documents({"status": "active", "sale_date": {"$regex": f"^{month}"}}),
            "clients": await db.gestao_clients.count_documents({"status": {"$ne": "cancelled"}}),
            "products": await db.gestao_products.count_documents({}),
            "open_count": len(open_recs), "open_cents": sum(x["amount_cents"] for x in open_recs),
            "overdue_count": sum(1 for x in open_recs if x["due_date"] < t),
            "received_month_cents": (paid[0]["t"] if paid else 0) + (cash[0]["t"] if cash else 0),
            "month_plans_cents": plans.get(month, 0), "month_client_cancels": lost.get(month, (0, 0))[1],
            "chart": [{"month": m, "total_cents": by_month.get(m, 0), "plans_cents": plans.get(m, 0),
                       "cancelled_cents": cancelled.get(m, (0, 0))[0] + lost.get(m, (0, 0))[0],
                       "cancelled_count": cancelled.get(m, (0, 0))[1] + lost.get(m, (0, 0))[1],
                       "new_clients": new_clients.get(m, 0), "client_cancels": lost.get(m, (0, 0))[1], "lost_cents": lost.get(m, (0, 0))[0]} for m in months],
            "month_new_clients": new_clients.get(month, 0),
            "new_clients_goal": (await db.settings.find_one({"_id": "gestao"}, {"new_clients_goal": 1}) or {}).get("new_clients_goal") or 0,
        }

    class NewGoalIn(BaseModel):
        goal: int = Field(0, ge=0, le=100000)

    @r.put("/new-clients-goal")
    async def save_new_goal(body: NewGoalIn):
        await db.settings.update_one({"_id": "gestao"}, {"$set": {"new_clients_goal": body.goal, "updated_at": now_iso()}}, upsert=True)
        return {"goal": body.goal}

    return r
