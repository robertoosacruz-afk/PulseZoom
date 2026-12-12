"""Pulse Gestão: import clients, products, sales and open installments from another system's spreadsheet (CSV/XLSX/XLS)."""
import csv
import io
import re
import unicodedata
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from core import db, new_id, now_iso
from gestao import out, today

MAX_BYTES = 20 * 1024 * 1024
MAX_ROWS = 20000
Kind = Literal["clients", "products", "sales", "receivables"]


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    s = str(v).strip()
    return s[1:].strip() if s.startswith("'") else s  # Excel's "keep as text" apostrophe


def _table(rows: list[list]) -> dict:
    rows = [[_cell(c) for c in r] for r in rows]
    rows = [r for r in rows if any(r)]
    if not rows:
        return {"headers": [], "rows": []}
    width = max(len(r) for r in rows)
    headers = [h or f"Coluna {i + 1}" for i, h in enumerate(rows[0] + [""] * (width - len(rows[0])))]
    return {"headers": headers, "rows": [r + [""] * (width - len(r)) for r in rows[1:MAX_ROWS + 1]]}


def parse_sheets(raw: bytes, filename: str) -> list[dict]:
    name = filename.lower()
    if name.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        return [{"name": ws.title, **_table([list(r) for r in ws.iter_rows(values_only=True)])} for ws in wb.worksheets]
    if name.endswith(".xls"):
        import xlrd
        wb = xlrd.open_workbook(file_contents=raw)
        sheets = []
        for sh in wb.sheets():
            rows = []
            for i in range(sh.nrows):
                row = []
                for c in sh.row(i):
                    row.append(xlrd.xldate_as_datetime(c.value, wb.datemode) if c.ctype == xlrd.XL_CELL_DATE else c.value)
                rows.append(row)
            sheets.append({"name": sh.name, **_table(rows)})
        return sheets
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:  # old systems often export Latin-1 / Windows-1252
        text = raw.decode("cp1252", errors="replace")
    sample = text[:5000]
    delim = max([";", ",", "\t", "|"], key=sample.count)
    return [{"name": filename, **_table(list(csv.reader(io.StringIO(text), delimiter=delim)))}]


# ---------------- Value parsing ----------------
def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def digits(s: str) -> str:
    return re.sub(r"\D", "", str(s or ""))


def money(s: str) -> int | None:
    t = re.sub(r"[^\d,.\-]", "", str(s or ""))
    if not t or t in "-.,":
        return None
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    elif t.count(".") > 1 or re.fullmatch(r"-?\d{1,3}\.\d{3}", t):
        t = t.replace(".", "")
    try:
        return round(float(t) * 100)
    except ValueError:
        return None


def to_date(s: str) -> str | None:
    t = str(s or "").strip()[:19]
    if not t:
        return None
    if re.fullmatch(r"\d{4,5}(\.0)?", t) and 20000 < float(t) < 80000:  # Excel serial number
        return (date(1899, 12, 30) + timedelta(days=int(float(t)))).isoformat()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%Y/%m/%d", "%Y-%m-%dT%H:%M:%S", "%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(t if "%H" in fmt else t[:10], fmt).date().isoformat()
        except ValueError:
            continue
    return None


def payment(s: str) -> str:
    n = norm(s)
    if "pix" in n:
        return "pix"
    if any(k in n for k in ("cart", "credito", "debito", "card", "visa", "master", "elo")):
        return "cartao"
    if any(k in n for k in ("prazo", "crediario", "boleto", "parcel", "fiado", "promiss", "carne")):
        return "prazo"
    return "dinheiro"


def is_paid(s: str) -> bool:
    words = norm(s).split()
    if any(w in ("nao", "aberto", "aberta", "pendente", "aguardando", "vencido", "vencida", "atrasado", "atrasada", "a") for w in words):
        return False
    return any(w in ("pago", "paga", "pagto", "quitado", "quitada", "recebido", "recebida", "baixado", "baixada", "liquidado",
                     "liquidada", "sim", "s", "true", "1", "verdadeiro", "x") for w in words)


def is_cancelled(s: str) -> bool:
    return any(k in norm(s) for k in ("cancel", "estorn", "exclu"))


# ---------------- Matching ----------------
def client_keys(document: str, phone: str) -> dict:
    d, p = digits(document), digits(phone)
    if p.startswith("55") and len(p) in (12, 13):  # drop Brazil's country code; keep DDD + number intact
        p = p[2:]
    if len(p) == 10 and p[2] in "6789":  # old mobile format without the 9th digit (WhatsApp often sends it this way)
        p = p[:2] + "9" + p[2:]
    return {"doc_key": d if len(d) >= 8 else None, "phone_key": p[-11:] if len(p) >= 8 else None, "keys_v": 3}


async def backfill_keys() -> None:
    await db.gestao_clients.update_many({"plan.due_date": {"$type": "string"}, "plan.due_day": None},
                                        [{"$set": {"plan.due_day": {"$toInt": {"$substrCP": ["$plan.due_date", 8, 2]}}}}])
    async for c in db.gestao_clients.find({"keys_v": {"$ne": 3}}, {"document": 1, "phone": 1}):
        await db.gestao_clients.update_one({"_id": c["_id"]}, {"$set": client_keys(c.get("document"), c.get("phone"))})


async def find_client(row: dict) -> dict | None:
    keys = client_keys(row.get("document"), row.get("phone"))
    for field in ("doc_key", "phone_key"):
        if keys[field]:
            c = await db.gestao_clients.find_one({"$or": [{field: keys[field]}, {"phone2_key": keys[field]}]} if field == "phone_key" else {field: keys[field]})
            if c:
                return c
    name = (row.get("client") or row.get("name") or "").strip()
    if name:
        return await db.gestao_clients.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}})
    return None


async def client_for(row: dict, batch: str, stats: dict) -> dict | None:
    c = await find_client({"document": row.get("document"), "phone": row.get("phone"), "client": row.get("client")})
    if c:
        return c
    name = (row.get("client") or "").strip()
    if not name:
        return None
    c = {"_id": new_id(), "name": name[:120], "phone": row.get("phone", "")[:30], "document": row.get("document", "")[:20], "email": "",
         "address": {"street": "", "number": "", "district": "", "city": "", "state": "", "zip": ""}, "birth_date": None, "notes": "",
         "created_at": now_iso(), "import_id": batch, **client_keys(row.get("document"), row.get("phone"))}
    await db.gestao_clients.insert_one(c)
    stats["clients_created"] = stats.get("clients_created", 0) + 1
    return c


# ---------------- Row importers ----------------
async def imp_client(r: dict, batch: str, stats: dict) -> str:
    from gestao_plan import sync_plan_charge
    name = (r.get("name") or "").strip()
    if not name:
        return "Sem nome"
    for k in ("phone", "phone2"):  # spreadsheets often keep numbers as text with a leading apostrophe
        r[k] = (r.get(k) or "").strip().lstrip("'").strip()
    fields = {"name": name[:120], "phone": r.get("phone", "")[:30], "document": r.get("document", "")[:20], "email": r.get("email", "")[:120],
              "birth_date": to_date(r.get("birth_date")), "notes": r.get("notes", "")[:2000]}
    addr = {k: r.get(k, "")[:160] for k in ("street", "number", "district", "city", "state", "zip")}
    addr["state"] = addr["state"].upper()[:2]
    fields["phone2"] = r.get("phone2", "")[:30]
    screens = digits(r.get("screens", ""))[:3]
    plan = {"server": r.get("server", "")[:60], "plan": r.get("plan", "")[:60], "value_cents": money(r.get("value")),
            "payment_method": r.get("payment_method", "")[:40], "screens": int(screens) if screens else None,
            "total_cost_cents": money(r.get("total_cost")), "credits": r.get("credits", "")[:30], "pix": r.get("pix", "")[:500],
            "due_date": to_date(r.get("due_date"))}
    plan["due_day"] = int(plan["due_date"][8:]) if plan["due_date"] else None
    info = {"source": r.get("source", "")[:60], "referred_by": r.get("referred_by", "")[:120], "device": r.get("device", "")[:80],
            "app": r.get("app", "")[:60], "app_due": to_date(r.get("app_due")), "mac": r.get("mac", "")[:40],
            "device_key": r.get("device_key", "")[:80], "m3u": r.get("m3u", "")[:1000], "signup_date": to_date(r.get("signup_date")),
            "no_messages_until": to_date(r.get("no_messages_until"))}
    if r.get("receive_messages", "").strip():
        info["no_messages"] = norm(r["receive_messages"]) in ("nao", "n", "false", "0", "no")
    for key, val in (("servers", plan["server"]), ("plans", plan["plan"]), ("devices", info["device"]), ("apps", info["app"]),
                     ("sources", info["source"]), ("payment_methods", plan["payment_method"])):
        if val:
            stats.setdefault("lists", {}).setdefault(key, set()).add(val)
    existing = await find_client({"document": r.get("document"), "phone": r.get("phone") or r.get("phone2")})
    if existing:
        existing = await db.gestao_clients.find_one({"_id": existing["_id"]})
    same_doc = existing and client_keys(r.get("document"), "")["doc_key"] and existing.get("doc_key") == client_keys(r.get("document"), "")["doc_key"]
    if existing and not same_doc and norm(existing.get("name", "")) != norm(name):
        # same phone, different person (family sharing a number): match the one with this name, or keep both
        pk = client_keys("", r.get("phone"))["phone_key"]
        existing = next((c for c in await db.gestao_clients.find({"$or": [{"phone_key": pk}, {"phone2_key": pk}]}).to_list(20)
                         if norm(c.get("name", "")) == norm(name)), None) if pk else None
    if existing:  # user's choice: the backup updates existing clients (empty cells don't erase data)
        patch = {k: v for k, v in fields.items() if v}
        patch.update({f"address.{k}": v for k, v in addr.items() if v})
        patch.update({f"plan.{k}": v for k, v in plan.items() if v not in (None, "")})
        if plan["due_date"] and plan["due_date"] == (existing.get("plan") or {}).get("due_date"):
            patch.pop("plan.due_day", None)  # same date again: keep the fixed billing day already stored
        patch.update({f"info.{k}": v for k, v in info.items() if v not in (None, "")})
        if plan["value_cents"] and plan["due_date"] and "billing" not in (existing.get("plan") or {}):
            patch["plan.billing"] = True  # never re-enables billing the owner switched off
        merged = {**existing, **patch}
        patch.update(client_keys(merged.get("document"), merged.get("phone")))
        patch["phone2_key"] = client_keys("", merged.get("phone2"))["phone_key"]
        await db.gestao_clients.update_one({"_id": existing["_id"]}, {"$set": {**patch, "updated_at": now_iso()}})
        await sync_plan_charge(existing["_id"], allow_past=False)
        return "updated"
    cid = new_id()
    await db.gestao_clients.insert_one({"_id": cid, **fields, "address": addr, "plan": {**plan, "billing": bool(plan["value_cents"] and plan["due_date"])},
                                       "info": info, "created_at": now_iso(), "import_id": batch,
                                       **client_keys(fields["document"], fields["phone"]), "phone2_key": client_keys("", fields["phone2"])["phone_key"]})
    await sync_plan_charge(cid, allow_past=False)  # overdue dates from the old system don't become charges
    return "created"


async def imp_product(r: dict, batch: str, stats: dict) -> str:
    name = (r.get("name") or "").strip()
    if not name:
        return "Sem nome"
    code = r.get("code", "").strip()[:40]
    price = money(r.get("price"))
    q = {"code": code} if code else {"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}}
    existing = await db.gestao_products.find_one(q)
    active = not any(k in norm(r.get("active")) for k in ("inativ", "nao", "desativ", "false", "0"))
    if existing:
        await db.gestao_products.update_one({"_id": existing["_id"]}, {"$set": {
            "name": name[:120], **({"price_cents": price} if price is not None else {}), "active": active, "updated_at": now_iso()}})
        return "updated"
    await db.gestao_products.insert_one({"_id": new_id(), "name": name[:120], "code": code, "price_cents": max(price or 0, 0),
                                        "active": active, "created_at": now_iso(), "import_id": batch})
    return "created"


async def imp_sale(r: dict, batch: str, stats: dict, user: dict) -> str:
    client = await client_for(r, batch, stats)
    if not client:
        return "Sem cliente"
    total = money(r.get("total"))
    qty = max(int(money(r.get("qty")) or 100) // 100, 1)
    unit = money(r.get("unit_price"))
    if total is None and unit is not None:
        total = unit * qty
    if total is None:
        return "Sem valor"
    sale_date = to_date(r.get("date"))
    if not sale_date:
        return "Data inválida"
    pname = (r.get("product") or "").strip() or "Venda importada"
    prod = await db.gestao_products.find_one({"name": {"$regex": f"^{re.escape(pname)}$", "$options": "i"}}) if r.get("product") else None
    discount = max(money(r.get("discount")) or 0, 0)
    item_total = total + discount
    unit_cents = unit if unit is not None else item_total // qty
    ref = r.get("ref", "")[:60]
    dup = {"external_ref": ref} if ref else {"client_id": client["_id"], "sale_date": sale_date, "total_cents": total, "import_id": {"$exists": True}}
    if await db.gestao_sales.find_one(dup, {"_id": 1}):  # same backup imported again
        return "Já importada antes"
    await db.gestao_sales.insert_one({
        "_id": new_id(), "client_id": client["_id"], "client_name": client["name"],
        "items": [{"product_id": prod["_id"] if prod else None, "name": pname[:120], "qty": qty, "unit_cents": unit_cents, "total_cents": item_total}],
        "subtotal_cents": item_total, "discount_cents": discount, "total_cents": total, "payment": payment(r.get("payment")),
        "installments": max(int(money(r.get("installments")) or 100) // 100, 1), "first_due": None, "sale_date": sale_date,
        "status": "cancelled" if is_cancelled(r.get("status")) else "active", "external_ref": r.get("ref", "")[:60],
        "created_by": user["_id"], "created_by_name": "Importação", "created_at": now_iso(), "import_id": batch})
    return "created"


async def imp_receivable(r: dict, batch: str, stats: dict) -> str:
    client = await client_for(r, batch, stats)
    if not client:
        return "Sem cliente"
    amount = money(r.get("amount"))
    if not amount or amount <= 0:
        return "Sem valor"
    due = to_date(r.get("due_date"))
    if not due:
        return "Vencimento inválido"
    paid = is_paid(r.get("status")) or bool(to_date(r.get("paid_date")))
    num = max(int(money(r.get("number")) or 100) // 100, 1)
    of = max(int(money(r.get("of")) or 100) // 100, num)
    if await db.gestao_receivables.find_one({"client_id": client["_id"], "due_date": due, "amount_cents": amount, "number": num,
                                             "import_id": {"$exists": True}, "status": {"$ne": "cancelled"}}, {"_id": 1}):
        return "Já importada antes"
    await db.gestao_receivables.insert_one({
        "_id": new_id(), "sale_id": None, "client_id": client["_id"], "client_name": client["name"], "number": num, "of": of,
        "amount_cents": amount, "due_date": due, "status": "paid" if paid else "open",
        **({"paid_date": to_date(r.get("paid_date")) or due, "paid_method": "dinheiro", "paid_at": now_iso()} if paid else {}),
        "description": r.get("description", "")[:160], "created_at": now_iso(), "import_id": batch})
    return "created"


class ImportBody(BaseModel):
    batch_id: str | None = None
    filename: str = Field("", max_length=200)
    rows: list[dict[str, str]] = Field(max_length=1000)
    final: bool = False


def router(approved_user) -> APIRouter:
    r = APIRouter(prefix="/api/gestao/import", dependencies=[Depends(approved_user)])

    @r.post("/parse")
    async def parse(file: UploadFile = File(...)):
        raw = await file.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise HTTPException(413, "Arquivo maior que 20 MB")
        if not (file.filename or "").lower().endswith((".csv", ".txt", ".xlsx", ".xlsm", ".xls")):
            raise HTTPException(400, "Envie uma planilha .xlsx, .xls ou .csv")
        try:
            sheets = parse_sheets(raw, file.filename)
        except Exception:
            raise HTTPException(400, "Não consegui ler esta planilha. Exporte de novo como .xlsx ou .csv")
        sheets = [s for s in sheets if s["headers"]]
        if not sheets:
            raise HTTPException(400, "A planilha está vazia")
        return {"sheets": sheets}

    @r.post("/{kind}")
    async def run(kind: Kind, body: ImportBody, user=Depends(approved_user)):
        batch = body.batch_id or new_id()
        if not body.batch_id:
            await db.gestao_imports.insert_one({"_id": batch, "kind": kind, "filename": body.filename, "status": "running",
                                                "created": 0, "updated": 0, "errors": [], "error_count": 0,
                                                "by_name": user.get("name") or user.get("email"), "created_at": now_iso()})
        await backfill_keys()
        stats: dict = {}
        created = updated = 0
        errors = []
        for i, row in enumerate(body.rows):
            row = {k: (v or "").strip() for k, v in row.items()}
            try:
                if kind == "clients":
                    res = await imp_client(row, batch, stats)
                elif kind == "products":
                    res = await imp_product(row, batch, stats)
                elif kind == "sales":
                    res = await imp_sale(row, batch, stats, user)
                else:
                    res = await imp_receivable(row, batch, stats)
            except Exception as e:  # one bad row must not stop the rest of the backup
                res = f"Erro: {e}"[:80]
            if res == "created":
                created += 1
            elif res == "updated":
                updated += 1
            else:
                errors.append({"row": row.get("_line") or i + 1, "reason": res})
        for key, vals in stats.get("lists", {}).items():  # new servers/plans/devices… found in the sheet join the lists
            from gestao_extra import PAYMENT_METHODS, list_setting
            from gestao_plan import LIST_DEFAULTS
            setting = key if key == "payment_methods" else f"list_{key}"
            cur = await list_setting(setting, PAYMENT_METHODS if key == "payment_methods" else LIST_DEFAULTS[key])
            have = {norm(x) for x in cur}
            extra = sorted({v for v in vals if norm(v) not in have}, key=str.lower)
            if extra:
                await db.settings.update_one({"_id": "gestao"}, {"$set": {setting: cur + extra}}, upsert=True)
        await db.gestao_imports.update_one({"_id": batch}, {
            "$inc": {"created": created, "updated": updated, "error_count": len(errors), "clients_created": stats.get("clients_created", 0)},
            "$push": {"errors": {"$each": errors[:200], "$slice": 500}},
            "$set": {"status": "done" if body.final else "running", "finished_at": now_iso()}})
        return {"batch_id": batch, "created": created, "updated": updated, "errors": errors, "clients_created": stats.get("clients_created", 0)}

    @r.get("")
    async def history():
        return [out(d) for d in await db.gestao_imports.find({}, {"errors": {"$slice": 50}}).sort("created_at", -1).to_list(30)]

    @r.post("/{batch_id}/undo")
    async def undo(batch_id: str):
        """Removes only what this import created (updates to existing clients/products stay)."""
        imp = await db.gestao_imports.find_one({"_id": batch_id})
        if not imp or imp.get("status") == "undone":
            raise HTTPException(404, "Importação não encontrada ou já desfeita")
        removed = 0
        for col in ("gestao_receivables", "gestao_sales", "gestao_products", "gestao_clients"):
            q = {"import_id": batch_id}
            if col == "gestao_clients":  # keep clients that got real sales after the import
                used = await db.gestao_sales.distinct("client_id", {"import_id": {"$ne": batch_id}, "status": "active"})
                q["_id"] = {"$nin": used}
                gone = await db.gestao_clients.distinct("_id", q)
                await db.gestao_receivables.update_many({"plan_client_id": {"$in": gone}, "status": "open"}, {"$set": {"status": "cancelled"}})
            removed += (await db[col].delete_many(q)).deleted_count
        await db.gestao_imports.update_one({"_id": batch_id}, {"$set": {"status": "undone", "undone_at": now_iso(), "removed": removed}})
        return {"removed": removed}

    return r


__all__ = ["router", "today"]
