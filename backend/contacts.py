import csv
import io
import quopri
import re
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from pymongo import UpdateOne

from core import db, new_id, now_iso, phone_key
from realtime import notify
from outbox import enqueue_command

router = APIRouter(prefix="/contacts")
MAX_IMPORT = 10_000
MAX_IMPORT_BYTES = 20 * 1024 * 1024


class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str = Field(min_length=8, max_length=40)
    device: str = Field("", max_length=120)
    app: str = Field("", max_length=120)
    mac: str = Field("", max_length=60)
    key: str = Field("", max_length=200)
    client_type: Optional[Literal["P2P", "IPTV", "IPTV + P2P"]] = None
    points: Optional[int] = Field(None, ge=0, le=999)
    has_cell_point: Optional[bool] = None
    notes: str = Field("", max_length=10000)


def contact_out(doc: dict) -> dict:
    d = {**doc}
    d["id"] = d.pop("_id")
    d["needs_review"] = d.get("source") == "call" and not d.get("reviewed")
    return d


async def sync_conversation_names(names_by_key: dict[str, str]) -> None:
    if not names_by_key:
        return
    async for c in db.conversations.find({"phone_key": {"$in": list(names_by_key)}}, {"phone_key": 1}):
        await db.conversations.update_one({"_id": c["_id"]}, {"$set": {"customer_name": names_by_key[c["phone_key"]]}})


@router.get("")
async def list_contacts(search: str = "", client_type: str = "", review: bool = False, page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=200)):
    q: dict = {}
    if search:
        rx = {"$regex": re.escape(search), "$options": "i"}
        q["$or"] = [{"name": rx}, {"phone": rx}, {"mac": rx}, {"key": rx}, {"device": rx}, {"app": rx}, {"notes": rx}]
        digits = re.sub(r"\D", "", search)
        if len(digits) >= 4:
            q["$or"].append({"phone_key": {"$regex": digits}})
            norm = phone_key(digits)
            if norm and norm != digits:
                q["$or"].append({"phone_key": norm})
            if len(digits) >= 9 and digits[-9] == "9":  # BR mobile typed with the 9th digit
                q["$or"].append({"phone_key": {"$regex": digits[-8:] + "$"}})
    if client_type in ("P2P", "IPTV", "IPTV + P2P"):
        q["client_type"] = client_type
    if review:
        q.update({"source": "call", "reviewed": {"$ne": True}})
    total = await db.contacts.count_documents(q)
    docs = await db.contacts.find(q).sort("name", 1).skip((page - 1) * limit).limit(limit).to_list(limit)
    review_total = await db.contacts.count_documents({"source": "call", "reviewed": {"$ne": True}})
    return {"items": [contact_out(d) for d in docs], "total": total, "page": page, "limit": limit, "review_total": review_total}


@router.get("/by-phone")
async def get_by_phone(phone: str):
    k = phone_key(phone)
    doc = await db.contacts.find_one({"phone_key": k}) if k else None
    return contact_out(doc) if doc else None


async def _link_conversation(conversation_id: str | None, body: ContactIn, k: str) -> None:
    """The chat the form was opened from takes the saved name (and the phone, if it had none)."""
    if not conversation_id:
        return
    q = {"_id": conversation_id, "is_group": {"$ne": True}}
    await db.conversations.update_one(q, {"$set": {"customer_name": body.name}})
    await db.conversations.update_one({**q, "customer_phone": {"$in": [None, ""]}}, {"$set": {"customer_phone": body.phone, "phone_key": k}})


class RenameIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)


@router.put("/rename-chat/{conversation_id}")
async def rename_chat(conversation_id: str, body: RenameIn):
    """Edit only the name from the chat header: the contact (created if missing) and every chat of that number."""
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Escreva o nome")
    conv = await db.conversations.find_one({"_id": conversation_id}, {"phone_key": 1, "customer_phone": 1, "is_group": 1})
    if not conv:
        raise HTTPException(404, "Conversa não encontrada")
    k = conv.get("phone_key")
    if k and not conv.get("is_group"):
        res = await db.contacts.update_one({"phone_key": k}, {"$set": {"name": name, "reviewed": True, "updated_at": now_iso()}})
        if not res.matched_count:
            doc = ContactIn(name=name, phone=conv.get("customer_phone") or k).model_dump()
            await db.contacts.insert_one({"_id": new_id(), **doc, "phone_key": k, "source": "chat", "created_at": now_iso(), "updated_at": now_iso()})
        await sync_conversation_names({k: name})
    await db.conversations.update_one({"_id": conversation_id}, {"$set": {"customer_name": name}})
    await notify(conversation_id, "contact")
    return {"name": name}


@router.post("")
async def create_contact(body: ContactIn, conversation_id: Optional[str] = None):
    k = phone_key(body.phone)
    if not k:
        raise HTTPException(422, "Telefone inválido")
    existing = await db.contacts.find_one({"phone_key": k}, {"name": 1})
    if existing:
        raise HTTPException(409, {"message": "Já existe um cliente com esse telefone", "contact_id": existing["_id"],
                                  "name": existing.get("name")})
    doc = {"_id": new_id(), **body.model_dump(), "mac": body.mac.upper().strip(), "phone_key": k,
           "source": "manual", "created_at": now_iso(), "updated_at": now_iso()}
    await db.contacts.insert_one(doc)
    await sync_conversation_names({k: body.name})
    await _link_conversation(conversation_id, body, k)
    return contact_out(doc)


@router.put("/{contact_id}")
async def update_contact(contact_id: str, body: ContactIn, conversation_id: Optional[str] = None):
    k = phone_key(body.phone)
    if not k:
        raise HTTPException(422, "Telefone inválido")
    other = await db.contacts.find_one({"phone_key": k, "_id": {"$ne": contact_id}}, {"name": 1})
    if other:
        raise HTTPException(409, {"message": "Já existe outro cliente com esse telefone", "contact_id": other["_id"], "name": other.get("name")})
    res = await db.contacts.update_one(
        {"_id": contact_id},
        {"$set": {**body.model_dump(), "mac": body.mac.upper().strip(), "phone_key": k, "reviewed": True, "updated_at": now_iso()}},
    )
    if not res.matched_count:
        raise HTTPException(404, "Cliente não encontrado")
    await sync_conversation_names({k: body.name})
    await _link_conversation(conversation_id, body, k)
    return contact_out(await db.contacts.find_one({"_id": contact_id}))


@router.delete("/{contact_id}")
async def delete_contact(contact_id: str):
    await db.contacts.delete_one({"_id": contact_id})
    return {"ok": True}


# ---------------- import ----------------
def _decode(raw: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def _vcard_value(line: str) -> str:
    head, _, value = line.partition(":")
    if "QUOTED-PRINTABLE" in head.upper():
        charset = re.search(r"CHARSET=([\w-]+)", head, re.I)
        value = quopri.decodestring(value.encode()).decode(charset.group(1) if charset else "utf-8", errors="ignore")
    return value.replace("\\,", ",").replace("\\;", ";").strip()


def _unfold_vcf(text: str) -> list[str]:
    lines = re.sub(r"\r?\n[ \t]", "", text).splitlines()  # RFC folding
    out: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        # quoted-printable soft breaks only on QP properties (base64 PHOTO may end with '=')
        if "QUOTED-PRINTABLE" in line.split(":", 1)[0].upper():
            while line.endswith("=") and i + 1 < len(lines):
                i += 1
                line = line[:-1] + lines[i]
        out.append(line)
        i += 1
    return out


def _vcard_name(line: str, up: str, current: str) -> str:
    if up.startswith("FN"):
        return _vcard_value(line) or current
    if not current and (up.startswith("N:") or up.startswith("N;")):
        parts = [p for p in _vcard_value(line).split(";") if p]
        return " ".join(reversed(parts[:2])) if parts else ""
    return current


def _is_tel(up: str) -> bool:
    return up.startswith("TEL") or ".TEL" in up.split(":")[0]


def parse_vcf(text: str) -> list[tuple[str, str]]:
    out, name, phones = [], "", []
    for line in _unfold_vcf(text):
        up = line.upper()
        if up.startswith("BEGIN:VCARD"):
            name, phones = "", []
        elif up.startswith("END:VCARD"):
            out.extend((name, p) for p in phones)
        elif _is_tel(up):
            phones.append(_vcard_value(line))
        else:
            name = _vcard_name(line, up, name)
    return out


PHONE_WORDS = ("phone", "telefone", "celular", "número", "numero", "whatsapp", "fone")
PHONE_EXCLUDE = ("type", "tipo", "label")
FULL_NAME_COLS = ("name", "nome", "full name", "nome completo", "display name")
FIRST_NAME_COLS = ("first name", "given name", "primeiro nome", "nome próprio")
LAST_NAME_COLS = ("last name", "family name", "sobrenome")


def _sniff(text: str):
    try:
        return csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        return csv.excel


def _csv_columns(headers: list[str]) -> dict[str, list[str]]:
    low = {h: (h or "").lower() for h in headers}
    return {
        "phone": [h for h in headers if any(w in low[h] for w in PHONE_WORDS) and not any(w in low[h] for w in PHONE_EXCLUDE)],
        "full": [h for h in headers if low[h] in FULL_NAME_COLS],
        "parts": [h for h in headers if low[h] in FIRST_NAME_COLS] + [h for h in headers if low[h] in LAST_NAME_COLS],
    }


def _csv_row_entries(row: dict, cols: dict[str, list[str]]) -> list[tuple[str, str]]:
    name = next((row[c].strip() for c in cols["full"] if row.get(c)), "")
    name = name or " ".join(row[c].strip() for c in cols["parts"] if row.get(c)).strip()
    phones = [p.strip() for c in cols["phone"] for p in (row.get(c) or "").split(":::")]
    return [(name, p) for p in phones if p]


def parse_csv(text: str) -> list[tuple[str, str]]:
    dialect = _sniff(text)
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    headers = reader.fieldnames or []
    cols = _csv_columns(headers)
    if not cols["phone"] and len(headers) >= 2:  # headerless "nome,telefone"
        return [(row[0].strip(), row[1].strip()) for row in csv.reader(io.StringIO(text), dialect=dialect) if len(row) >= 2]
    return [entry for row in reader for entry in _csv_row_entries(row, cols)]


def _dedupe_entries(entries: list[tuple[str, str]]) -> tuple[dict[str, tuple[str, str]], int]:
    """Unique entries by canonical phone (keeping a named one) and how many phones were unusable."""
    seen: dict[str, tuple[str, str]] = {}
    invalid = 0
    for name, phone in entries:
        k = phone_key(phone)
        if not k:
            invalid += 1
        elif k not in seen or (not seen[k][0] and name):
            seen[k] = (name.strip(), phone.strip())
    return seen, invalid


def _upsert_op(k: str, name: str, phone: str, source: str) -> UpdateOne:
    return UpdateOne({"phone_key": k}, {"$setOnInsert": {
        "_id": new_id(), "phone_key": k, "phone": phone, "name": name or phone, "device": "", "app": "",
        "mac": "", "key": "", "client_type": None, "has_cell_point": None, "notes": "", "source": source,
        "created_at": now_iso(), "updated_at": now_iso(),
    }}, upsert=True)


async def import_entries(entries: list[tuple[str, str]], source: str) -> dict:
    seen, invalid = _dedupe_entries(entries)
    if len(seen) > MAX_IMPORT:
        raise HTTPException(413, f"Limite de {MAX_IMPORT:,} contatos por importação".replace(",", "."))
    ops = [_upsert_op(k, name, phone, source) for k, (name, phone) in seen.items()]
    created = 0
    for i in range(0, len(ops), 1000):
        created += (await db.contacts.bulk_write(ops[i:i + 1000], ordered=False)).upserted_count
    await sync_conversation_names({k: v[0] for k, v in seen.items() if v[0]})
    return {"created": created, "existing": len(seen) - created, "invalid": invalid, "total": len(seen)}


@router.post("/import")
async def import_file(file: UploadFile = File(...)):
    raw = await file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(413, "Arquivo muito grande (máx. 20 MB)")
    text = _decode(raw)
    name = (file.filename or "").lower()
    entries = parse_vcf(text) if name.endswith(".vcf") or "BEGIN:VCARD" in text[:2000].upper() else parse_csv(text)
    if not entries:
        raise HTTPException(422, "Nenhum contato encontrado. Use um arquivo .vcf ou .csv com nome e telefone.")
    return await import_entries(entries, "arquivo")


IMPORT_JOB_TIMEOUT = timedelta(minutes=5)


def job_out(doc: dict | None) -> dict | None:
    if not doc:
        return None
    d = {**doc}
    d["id"] = d.pop("_id")
    return d


@router.post("/import-whatsapp")
async def import_whatsapp():
    """Queued for the replica that owns the WhatsApp socket; poll /import-whatsapp/latest for the result."""
    state = await db.wa_connection.find_one({"_id": "singleton"}, {"paired": 1}) or {}
    if not state.get("paired"):
        raise HTTPException(409, "Conecte o WhatsApp primeiro")
    since = (datetime.now(timezone.utc) - IMPORT_JOB_TIMEOUT).isoformat()
    active = await db.import_jobs.find_one({"status": {"$in": ["queued", "running"]}, "created_at": {"$gt": since}})
    if active:
        return job_out(active)
    job = {"_id": new_id(), "status": "queued", "created_at": now_iso()}
    await db.import_jobs.insert_one(job)
    await enqueue_command("import_contacts", job_id=job["_id"])
    return job_out(job)


@router.get("/import-whatsapp/latest")
async def latest_whatsapp_import():
    doc = await db.import_jobs.find_one({}, sort=[("created_at", -1)])
    if doc and doc["status"] in ("queued", "running") and \
            datetime.fromisoformat(doc["created_at"]) < datetime.now(timezone.utc) - IMPORT_JOB_TIMEOUT:
        patch = {"status": "failed", "error": "A importação não respondeu. Tente novamente.", "finished_at": now_iso()}
        await db.import_jobs.update_one({"_id": doc["_id"], "status": doc["status"]}, {"$set": patch})
        doc.update(patch)
    return job_out(doc)
