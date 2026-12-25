"""PDF receipts/quotes and installment reminder texts for Pulse Gestão."""
import re
import unicodedata

from fpdf import FPDF

from core import db
from gestao import add_days, muted as is_muted, today
from gestao_extra import get_gsettings

PAY = {"dinheiro": "Dinheiro", "pix": "Pix", "cartao": "Cartão", "prazo": "A prazo", "assinatura": "Assinatura", "outro": "Outro"}


def brl(cents: int) -> str:
    s = f"{(cents or 0) / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {s}"


def br_date(iso: str | None) -> str:
    return "/".join(reversed(iso[:10].split("-"))) if iso else ""


def _t(s: str) -> str:
    return str(s or "").encode("latin-1", "replace").decode("latin-1")


def product_photos(doc: dict) -> dict[str, bytes]:
    """Small product photos for the PDF rows (blocking: call from a thread)."""
    import asyncio
    from storage import open_stream

    async def load():
        ids = [i["product_id"] for i in doc["items"] if i.get("product_id")]
        prods = await db.gestao_products.find({"_id": {"$in": ids}, "photo": {"$ne": None}}, {"photo": 1}).to_list(100)
        files = {f["_id"]: f for f in await db.files.find({"_id": {"$in": [p["photo"]["file_id"] for p in prods]}}).to_list(100)}
        return {p["_id"]: files[p["photo"]["file_id"]]["storage_path"] for p in prods if p["photo"]["file_id"] in files}
    out = {}
    for pid, path in asyncio.run_coroutine_threadsafe(load(), LOOP).result(30).items() if LOOP else []:
        try:
            out[pid] = b"".join(open_stream(path).iter_content(256 * 1024))
        except Exception:
            continue
    return out


LOOP = None


def build_pdf(kind: str, doc: dict, client: dict, company: str, receivables: list[dict] | None = None) -> bytes:
    """kind: 'receipt' (sale) or 'quote'."""
    pdf = FPDF(format="A4")
    pdf.set_auto_page_break(True, 15)
    pdf.add_page()
    pdf.set_fill_color(16, 185, 129)
    pdf.rect(0, 0, 210, 28, "F")
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 18)
    pdf.set_xy(12, 8)
    pdf.cell(120, 12, _t(company))
    pdf.set_font("Helvetica", "B", 12)
    title = "RECIBO DE VENDA" if kind == "receipt" else f"ORÇAMENTO Nº {doc.get('number', '')}"
    pdf.set_xy(100, 8)
    pdf.cell(98, 12, _t(title), align="R")
    pdf.set_text_color(30, 30, 30)
    pdf.set_xy(12, 34)
    pdf.set_font("Helvetica", "", 10)
    date = doc.get("sale_date") if kind == "receipt" else doc.get("created_at")
    lines = [f"Data: {br_date(date)}", f"Cliente: {client.get('name', '')}"]
    if client.get("document"):
        lines.append(f"CPF/CNPJ: {client['document']}")
    if client.get("phone"):
        lines.append(f"Telefone: {client['phone']}")
    if kind == "quote" and doc.get("valid_until"):
        lines.append(f"Válido até: {br_date(doc['valid_until'])}")
    for ln in lines:
        pdf.cell(0, 6, _t(ln), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_fill_color(240, 244, 242)
    for w, h, a in ((96, "Produto", "L"), (20, "Qtd", "C"), (36, "Unitário", "R"), (36, "Total", "R")):
        pdf.cell(w, 8, _t(h), fill=True, align=a)
    pdf.ln()
    pdf.set_font("Helvetica", "", 10)
    photos = product_photos(doc)
    for it in doc["items"]:
        img = photos.get(it.get("product_id"))
        h = 14 if img else 7
        if img:
            try:
                import io as _io
                pdf.image(_io.BytesIO(img), x=pdf.get_x() + 1, y=pdf.get_y() + 1, h=12)
                pdf.set_x(pdf.get_x() + 15)
                pdf.cell(81, h, _t(it["name"])[:45])
            except Exception:
                pdf.cell(96, h, _t(it["name"])[:55])
        else:
            pdf.cell(96, h, _t(it["name"])[:55])
        pdf.cell(20, h, str(it["qty"]), align="C")
        pdf.cell(36, h, _t(brl(it["unit_cents"])), align="R")
        pdf.cell(36, h, _t(brl(it["total_cents"])), align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    rows = [("Subtotal", brl(doc["subtotal_cents"]))]
    if doc.get("discount_cents"):
        rows.append(("Desconto", "- " + brl(doc["discount_cents"])))
    for k, v in rows:
        pdf.cell(152, 7, _t(k), align="R")
        pdf.cell(36, 7, _t(v), align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "B", 13)
    pdf.cell(152, 9, "TOTAL", align="R")
    pdf.cell(36, 9, _t(brl(doc["total_cents"])), align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    if kind == "receipt":
        pay = (doc.get("payment_label") or PAY.get(doc["payment"], doc["payment"])) + (
            f" em {doc['installments']}x" if doc["payment"] == "prazo" else " (mensal)" if doc["payment"] == "assinatura" else "")
        pdf.ln(3)
        pdf.cell(0, 6, _t(f"Pagamento: {pay}"), new_x="LMARGIN", new_y="NEXT")
        for rec in receivables or []:
            st = f"paga em {br_date(rec['paid_date'])}" if rec["status"] == "paid" else f"vence {br_date(rec['due_date'])}"
            label = f"Parcela {rec['number']}/{rec['of']}" if rec.get("of") else f"Mensalidade {rec['number']}"
            pdf.cell(0, 6, _t(f"  {label}: {brl(rec['amount_cents'])} - {st}"), new_x="LMARGIN", new_y="NEXT")
    if doc.get("notes"):
        pdf.ln(3)
        pdf.multi_cell(0, 6, _t(f"Observações: {doc['notes']}"))
    pdf.ln(8)
    pdf.set_font("Helvetica", "I", 9)
    pdf.set_text_color(110, 110, 110)
    pdf.cell(0, 6, _t("Obrigado pela preferência!" if kind == "receipt" else "Orçamento sujeito a confirmação."), align="C")
    return bytes(pdf.output())


TAG_RE = re.compile(r"\{([^{}\n]{1,40})\}")
ALIASES = {"proximovencimento": "proximo", "proxvencimento": "proximo", "datapagamento": "pagamento", "datadopagamento": "pagamento",
           "formapagamento": "forma", "formadepagamento": "forma", "valorpago": "valor", "cliente": "nome", "nomecliente": "nome"}


def tag_key(raw: str) -> str:
    """{NOME}, {Nome}, { nome }, {próximo_vencimento} all mean the same tag."""
    k = unicodedata.normalize("NFKD", raw).encode("ascii", "ignore").decode().lower()
    k = re.sub(r"[\s_\-]", "", k)
    return ALIASES.get(k, k)


def fill_tags(text: str, values: dict) -> str:
    return TAG_RE.sub(lambda m: values[tag_key(m.group(1))] if tag_key(m.group(1)) in values else m.group(0), text)


def reminder_text(template: str, client: dict, recs: list[dict], company: str, pix: str = "") -> str:
    t = today()
    def when(d: str) -> str:
        return "vence hoje" if d == t else f"venceu em {br_date(d)}" if d < t else f"vence em {br_date(d)}"
    lines = [f"• {'Mensalidade' if not r.get('of') else 'Parcela'} {r['number']}{'/' + str(r['of']) if r.get('of') else ''} - "
             f"{brl(r['amount_cents'])} - {when(r['due_date'])}" for r in recs]
    values = {"nome": client["name"].split()[0], "valor": brl(sum(r["amount_cents"] for r in recs)), "parcelas": "\n".join(lines),
              "vencimento": br_date(min(r["due_date"] for r in recs)), "empresa": company,
              "dia": str(int(min(r["due_date"] for r in recs)[8:10])), "plano": ((client.get("plan") or {}).get("plan") or ""), "pix": pix}
    return fill_tags(template, values)


DEFAULT_RECEIPT = ("Olá, {nome}! Recebemos seu pagamento. Obrigado!\n\n*Comprovante de pagamento*\nReferente: {referente}\nPlano: {plano}\n"
                   "Valor pago: *{valor}*\nData do pagamento: {pagamento}\nForma de pagamento: {forma}\nPróximo vencimento: *{proximo}*\n\n{empresa}")


def receipt_text(template: str, rec: dict, client: dict, company: str, next_due: str | None, pix: str = "") -> str:
    """Payment receipt written in the chat; a line whose tag has no value (e.g. no next due date) is left out."""
    ref = f"Parcela {rec['number']}/{rec['of']}" if rec.get("of") else f"Mensalidade {rec.get('number', '')}".strip()
    values = {"nome": client["name"].split()[0], "valor": brl(rec["amount_cents"]), "plano": ((client.get("plan") or {}).get("plan") or ""),
              "pagamento": br_date(rec["paid_date"]) if rec.get("paid_date") else "", "forma": rec.get("paid_method_label") or "",
              "proximo": br_date(next_due) if next_due else "", "referente": ref, "empresa": company, "pix": pix,
              "vencimento": br_date(next_due) if next_due else "",  # in a receipt, "vencimento" is the next one
              "vencimentopago": br_date(rec["due_date"]) if rec.get("due_date") else "", "dia": str(int(next_due[8:10])) if next_due else ""}
    lines = []
    for line in template.split("\n"):
        tags = [tag_key(t) for t in TAG_RE.findall(line) if tag_key(t) in values]
        if tags and all(not values[k] for k in tags):
            continue
        lines.append(fill_tags(line, values))
    return "\n".join(lines).strip()


def kind_of(due: str) -> str:
    t = today()
    return "today" if due == t else "overdue" if due < t else "before"


async def due_by_client(kind: str, offset: int | None = None) -> dict[str, list[dict]]:
    """Open installments for one reminder kind (due in 3 days / today / overdue, or a custom one `offset` days after the due date), by client."""
    t = today()
    due = add_days(t, -offset) if offset is not None else {"before": add_days(t, 3), "today": t, "overdue": {"$lt": t}}[kind]
    q = {"status": "open", "due_date": due, "client_id": {"$type": "string"}}
    groups: dict[str, list[dict]] = {}
    for r in await db.gestao_receivables.find(q).sort("due_date", 1).to_list(10000):
        groups.setdefault(r["client_id"], []).append(r)
    if isinstance(due, str):  # a chat reschedule moves the reminder days: the new date is the due date for them
        base = {c["_id"]: add_days(c["info"]["mute_by_reschedule"], 1) for c in await db.gestao_clients.find(
            {"info.mute_by_reschedule": {"$type": "string"}}, {"info.mute_by_reschedule": 1}).to_list(20000)}
        for cid in [c for c in groups if c in base]:
            groups[cid] = [r for r in groups[cid] if r["due_date"] >= base[cid]]
            if not groups[cid]:
                groups.pop(cid)
        moved = [c for c, b in base.items() if b == due]
        if moved:
            for r in await db.gestao_receivables.find({"status": "open", "client_id": {"$in": moved}, "due_date": {"$lte": due}}).sort("due_date", 1).to_list(10000):
                if r not in groups.get(r["client_id"], []):
                    groups.setdefault(r["client_id"], []).append(r)
    muted = await db.gestao_clients.find({"_id": {"$in": list(groups)}, "$or": [{"info.no_messages": True}, {"info.no_messages_until": {"$gte": t}}]},
                                         {"info": 1}).to_list(10000)
    for c in muted:  # clients who asked not to receive messages (for good, or until a date and time)
        if is_muted(c.get("info")):
            groups.pop(c["_id"], None)
    return groups


__all__ = ["build_pdf", "reminder_text", "due_by_client", "get_gsettings", "brl", "kind_of"]


def build_payment_pdf(rec: dict, client: dict, company: str, next_due: str | None) -> bytes:
    """Receipt for one paid installment / monthly charge."""
    pdf = FPDF(format="A4")
    pdf.add_page()
    pdf.set_fill_color(16, 185, 129)
    pdf.rect(0, 0, 210, 28, "F")
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 18)
    pdf.set_xy(12, 8)
    pdf.cell(120, 12, _t(company))
    pdf.set_font("Helvetica", "B", 12)
    pdf.set_xy(100, 8)
    pdf.cell(98, 12, _t("RECIBO DE PAGAMENTO"), align="R")
    pdf.set_text_color(30, 30, 30)
    pdf.set_xy(12, 36)
    plan = client.get("plan") or {}
    what = (f"Mensalidade - {rec.get('plan_label') or plan.get('plan') or 'Plano'}" if rec.get("plan_client_id")
            else f"Parcela {rec['number']}/{rec['of']}" if rec.get("of") else f"Mensalidade {rec['number']}")
    rows = [("Cliente", client.get("name", "")), ("CPF/CNPJ", client.get("document")), ("Telefone", client.get("phone")),
            ("Referente a", what), ("Servidor", plan.get("server") if rec.get("plan_client_id") else None),
            ("Vencimento", br_date(rec["due_date"])), ("Pago em", br_date(rec.get("paid_date"))),
            ("Forma de pagamento", rec.get("paid_method_label") or rec.get("method_label")), ("Próximo vencimento", br_date(next_due) if next_due else None)]
    for k, v in rows:
        if v:
            pdf.set_font("Helvetica", "B", 10)
            pdf.cell(48, 8, _t(k + ":"))
            pdf.set_font("Helvetica", "", 10)
            pdf.cell(0, 8, _t(str(v)), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)
    pdf.set_fill_color(240, 244, 242)
    pdf.set_font("Helvetica", "B", 15)
    pdf.cell(0, 14, _t(f"VALOR PAGO: {brl(rec.get('paid_amount_cents') or rec['amount_cents'])}"), fill=True, align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(8)
    pdf.set_font("Helvetica", "I", 9)
    pdf.set_text_color(110, 110, 110)
    pdf.cell(0, 6, _t("Obrigado pela preferência!"), align="C")
    return bytes(pdf.output())


def charge_text(template: str, client: dict, amount_cents: int | None, company: str) -> str:
    plan = client.get("plan") or {}
    values = {"nome": client["name"].split()[0], "valor": brl(amount_cents or 0), "vencimento": br_date(plan.get("due_date")),
              "plano": plan.get("plan") or "", "servidor": plan.get("server") or "", "pix": plan.get("pix") or "", "empresa": company}
    return fill_tags(template, values)
