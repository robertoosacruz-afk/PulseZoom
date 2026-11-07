"""
ZapFlow Multi-Atendimento - Backend
Shared WhatsApp team inbox with conversation assignment, tags, internal notes,
quick replies, AI reply suggestions, metrics and a mocked QR connection layer.
"""
import os
import uuid
import logging
import random
import asyncio
import httpx
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Literal

from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, Cookie, Response, HTTPException, Depends, Query
from fastapi.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel
from pydantic import BaseModel, Field, ConfigDict

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
FRONTEND_URL = os.environ.get("FRONTEND_URL", "")
SESSION_DATA_URL = os.environ.get(
    "EMERGENT_SESSION_DATA_URL",
    "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
)
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="ZapFlow API")
api = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("zapflow")


# ----------------------------- Helpers ---------------------------------------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


# ----------------------------- Models ----------------------------------------
class UserOut(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    email: str
    name: Optional[str] = None
    picture: Optional[str] = None
    presence: str = "online"


class SessionIn(BaseModel):
    session_id: str


class Conversation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    customer_name: str
    customer_phone: str
    customer_avatar: Optional[str] = None
    status: Literal["open", "in_progress", "resolved"] = "open"
    assigned_to: Optional[str] = None
    assigned_to_name: Optional[str] = None
    tags: List[str] = Field(default_factory=list)
    last_message: str = ""
    last_message_at: str = Field(default_factory=now_iso)
    unread: int = 0
    created_at: str = Field(default_factory=now_iso)


class Message(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    conversation_id: str
    author: Literal["customer", "attendant", "note"]
    author_id: Optional[str] = None
    author_name: Optional[str] = None
    text: str
    created_at: str = Field(default_factory=now_iso)


class QuickReply(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    shortcut: str
    title: str
    content: str
    category: str = "Geral"
    created_at: str = Field(default_factory=now_iso)


# --------------------------- Auth ---------------------------------------------
async def current_user(session_token: Optional[str] = Cookie(default=None)) -> dict:
    if not session_token:
        raise HTTPException(status_code=401, detail="Não autenticado")
    session = await db.sessions.find_one({"token": session_token})
    if not session:
        raise HTTPException(status_code=401, detail="Sessão inválida")
    user = await db.users.find_one({"_id": session["user_id"]})
    if not user:
        raise HTTPException(status_code=401, detail="Usuário não encontrado")
    return user


def user_public(u: dict) -> UserOut:
    return UserOut(
        id=str(u["_id"]),
        email=u.get("email", ""),
        name=u.get("name"),
        picture=u.get("picture"),
        presence=u.get("presence", "online"),
    )


@api.post("/auth/session", response_model=UserOut)
async def create_session(body: SessionIn, response: Response):
    try:
        async with httpx.AsyncClient(timeout=10) as hc:
            r = await hc.get(SESSION_DATA_URL, headers={"X-Session-ID": body.session_id})
        if r.status_code != 200:
            raise HTTPException(status_code=401, detail="Falha ao validar sessão")
        identity = r.json()
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Serviço de autenticação indisponível")

    token = identity.get("session_token")
    email = (identity.get("email") or "").lower()
    external_id = str(identity.get("id") or identity.get("user_id") or email)
    if not token or not email:
        raise HTTPException(status_code=401, detail="Identidade incompleta")

    await db.users.update_one(
        {"_id": external_id},
        {
            "$set": {
                "email": email,
                "name": identity.get("name"),
                "picture": identity.get("picture"),
                "presence": "online",
                "updated_at": now_iso(),
            },
            "$setOnInsert": {"created_at": now_iso()},
        },
        upsert=True,
    )
    await db.sessions.replace_one(
        {"token": token},
        {"token": token, "user_id": external_id, "created_at": now_iso()},
        upsert=True,
    )
    user = await db.users.find_one({"_id": external_id})
    response.set_cookie(
        "session_token",
        token,
        httponly=True,
        secure=True,
        samesite="none",
        path="/",
        max_age=60 * 60 * 24 * 7,
    )
    return user_public(user)


@api.get("/auth/me", response_model=UserOut)
async def me(user=Depends(current_user)):
    return user_public(user)


@api.post("/auth/logout")
async def logout(response: Response, session_token: Optional[str] = Cookie(default=None)):
    if session_token:
        await db.sessions.delete_one({"token": session_token})
    response.delete_cookie("session_token", path="/")
    return {"ok": True}


@api.get("/team", response_model=List[UserOut])
async def team(user=Depends(current_user)):
    users = await db.users.find({}).to_list(100)
    return [user_public(u) for u in users]


# --------------------------- WhatsApp Mock Connection ------------------------
class WaConnection(BaseModel):
    status: Literal["disconnected", "waiting_qr", "connected"] = "disconnected"
    qr_code: Optional[str] = None
    phone: Optional[str] = None
    battery: Optional[int] = None
    device: Optional[str] = None
    updated_at: str = Field(default_factory=now_iso)


async def get_connection() -> dict:
    doc = await db.wa_connection.find_one({"_id": "singleton"})
    if not doc:
        doc = {"_id": "singleton", "status": "disconnected", "updated_at": now_iso()}
        await db.wa_connection.insert_one(doc)
    return doc


@api.get("/whatsapp/connection")
async def whatsapp_status(user=Depends(current_user)):
    doc = await get_connection()
    doc.pop("_id", None)
    return doc


@api.post("/whatsapp/qr/generate")
async def whatsapp_qr(user=Depends(current_user)):
    # Simulated QR string — in a real integration this comes from Baileys/whatsapp-web.js
    qr_payload = f"2@{uuid.uuid4().hex[:32]},{uuid.uuid4().hex[:20]},zapflow"
    await db.wa_connection.update_one(
        {"_id": "singleton"},
        {"$set": {"status": "waiting_qr", "qr_code": qr_payload, "updated_at": now_iso()}},
        upsert=True,
    )
    return {"qr_code": qr_payload, "status": "waiting_qr"}


@api.post("/whatsapp/connect")
async def whatsapp_connect(user=Depends(current_user)):
    await db.wa_connection.update_one(
        {"_id": "singleton"},
        {
            "$set": {
                "status": "connected",
                "qr_code": None,
                "phone": "+55 (11) 98765-4321",
                "battery": random.randint(72, 99),
                "device": "iPhone 15 Pro",
                "updated_at": now_iso(),
            }
        },
        upsert=True,
    )
    return {"ok": True}


@api.post("/whatsapp/disconnect")
async def whatsapp_disconnect(user=Depends(current_user)):
    await db.wa_connection.update_one(
        {"_id": "singleton"},
        {"$set": {"status": "disconnected", "qr_code": None, "updated_at": now_iso()}},
    )
    return {"ok": True}


# --------------------------- Conversations & Messages ------------------------
class MessageCreate(BaseModel):
    text: str
    kind: Literal["message", "note"] = "message"


class AssignBody(BaseModel):
    user_id: Optional[str] = None


class StatusBody(BaseModel):
    status: Literal["open", "in_progress", "resolved"]


class TagBody(BaseModel):
    tag: str


class SimulateBody(BaseModel):
    conversation_id: Optional[str] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    text: str


def conv_out(doc: dict) -> dict:
    doc = {**doc}
    doc["id"] = doc.pop("_id")
    return doc


def msg_out(doc: dict) -> dict:
    doc = {**doc}
    doc["id"] = doc.pop("_id")
    return doc


@api.get("/conversations")
async def list_conversations(
    status: Optional[str] = None,
    assigned: Optional[str] = None,
    search: Optional[str] = None,
    user=Depends(current_user),
):
    q: dict = {}
    if status and status != "all":
        q["status"] = status
    if assigned == "me":
        q["assigned_to"] = str(user["_id"])
    elif assigned == "unassigned":
        q["assigned_to"] = None
    if search:
        q["$or"] = [
            {"customer_name": {"$regex": search, "$options": "i"}},
            {"customer_phone": {"$regex": search, "$options": "i"}},
            {"last_message": {"$regex": search, "$options": "i"}},
        ]
    docs = await db.conversations.find(q).sort("last_message_at", -1).to_list(200)
    return [conv_out(d) for d in docs]


@api.get("/conversations/{conv_id}")
async def get_conversation(conv_id: str, user=Depends(current_user)):
    doc = await db.conversations.find_one({"_id": conv_id})
    if not doc:
        raise HTTPException(404, "Conversa não encontrada")
    await db.conversations.update_one({"_id": conv_id}, {"$set": {"unread": 0}})
    doc["unread"] = 0
    return conv_out(doc)


@api.get("/conversations/{conv_id}/messages")
async def get_messages(conv_id: str, user=Depends(current_user)):
    docs = await db.messages.find({"conversation_id": conv_id}).sort("created_at", 1).to_list(500)
    return [msg_out(d) for d in docs]


@api.post("/conversations/{conv_id}/messages")
async def send_message(conv_id: str, body: MessageCreate, user=Depends(current_user)):
    conv = await db.conversations.find_one({"_id": conv_id})
    if not conv:
        raise HTTPException(404, "Conversa não encontrada")
    author = "note" if body.kind == "note" else "attendant"
    mid = new_id()
    created = now_iso()
    doc = {
        "_id": mid,
        "conversation_id": conv_id,
        "author": author,
        "author_id": str(user["_id"]),
        "author_name": user.get("name") or user.get("email"),
        "text": body.text,
        "created_at": created,
    }
    await db.messages.insert_one(doc)
    update = {"last_message_at": created}
    if author == "attendant":
        update["last_message"] = body.text
        if conv.get("status") == "open":
            update["status"] = "in_progress"
        if not conv.get("assigned_to"):
            update["assigned_to"] = str(user["_id"])
            update["assigned_to_name"] = user.get("name") or user.get("email")
    await db.conversations.update_one({"_id": conv_id}, {"$set": update})
    return msg_out(doc)


@api.post("/conversations/{conv_id}/assign")
async def assign(conv_id: str, body: AssignBody, user=Depends(current_user)):
    target = None
    name = None
    if body.user_id:
        target_user = await db.users.find_one({"_id": body.user_id})
        if not target_user:
            raise HTTPException(404, "Atendente não encontrado")
        target = body.user_id
        name = target_user.get("name") or target_user.get("email")
    await db.conversations.update_one(
        {"_id": conv_id},
        {"$set": {"assigned_to": target, "assigned_to_name": name}},
    )
    return {"ok": True}


@api.post("/conversations/{conv_id}/status")
async def set_status(conv_id: str, body: StatusBody, user=Depends(current_user)):
    patch = {"status": body.status}
    if body.status == "resolved":
        patch["resolved_at"] = now_iso()
    await db.conversations.update_one({"_id": conv_id}, {"$set": patch})
    return {"ok": True}


@api.post("/conversations/{conv_id}/tags")
async def add_tag(conv_id: str, body: TagBody, user=Depends(current_user)):
    await db.conversations.update_one({"_id": conv_id}, {"$addToSet": {"tags": body.tag}})
    return {"ok": True}


@api.delete("/conversations/{conv_id}/tags/{tag}")
async def remove_tag(conv_id: str, tag: str, user=Depends(current_user)):
    await db.conversations.update_one({"_id": conv_id}, {"$pull": {"tags": tag}})
    return {"ok": True}


@api.post("/conversations/simulate")
async def simulate_incoming(body: SimulateBody, user=Depends(current_user)):
    """Dev helper: simulate a customer message coming in via WhatsApp."""
    if body.conversation_id:
        conv = await db.conversations.find_one({"_id": body.conversation_id})
        if not conv:
            raise HTTPException(404, "Conversa não encontrada")
    else:
        conv = {
            "_id": new_id(),
            "customer_name": body.customer_name or "Novo Contato",
            "customer_phone": body.customer_phone or f"+55 11 9{random.randint(1000,9999)}-{random.randint(1000,9999)}",
            "customer_avatar": f"https://api.dicebear.com/7.x/avataaars/svg?seed={new_id()}",
            "status": "open",
            "assigned_to": None,
            "assigned_to_name": None,
            "tags": [],
            "unread": 0,
            "created_at": now_iso(),
            "last_message": "",
            "last_message_at": now_iso(),
        }
        await db.conversations.insert_one(conv)
    created = now_iso()
    mid = new_id()
    await db.messages.insert_one({
        "_id": mid,
        "conversation_id": conv["_id"],
        "author": "customer",
        "author_id": None,
        "author_name": conv["customer_name"],
        "text": body.text,
        "created_at": created,
    })
    await db.conversations.update_one(
        {"_id": conv["_id"]},
        {"$set": {"last_message": body.text, "last_message_at": created},
         "$inc": {"unread": 1}},
    )
    return {"conversation_id": conv["_id"], "message_id": mid}


# --------------------------- Quick Replies -----------------------------------
class QuickReplyIn(BaseModel):
    shortcut: str
    title: str
    content: str
    category: str = "Geral"


@api.get("/quick-replies")
async def list_quick(user=Depends(current_user)):
    docs = await db.quick_replies.find({}).sort("shortcut", 1).to_list(200)
    return [{**d, "id": d.pop("_id")} for d in docs]


@api.post("/quick-replies")
async def create_quick(body: QuickReplyIn, user=Depends(current_user)):
    qid = new_id()
    doc = {"_id": qid, **body.model_dump(), "created_at": now_iso()}
    await db.quick_replies.insert_one(doc)
    return {**doc, "id": doc.pop("_id")}


@api.delete("/quick-replies/{qid}")
async def delete_quick(qid: str, user=Depends(current_user)):
    await db.quick_replies.delete_one({"_id": qid})
    return {"ok": True}


# --------------------------- AI Suggestions ----------------------------------
class SuggestBody(BaseModel):
    conversation_id: str
    tone: str = "Profissional"


@api.post("/ai/suggest")
async def ai_suggest(body: SuggestBody, user=Depends(current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(500, "EMERGENT_LLM_KEY não configurada")

    msgs = await db.messages.find({"conversation_id": body.conversation_id}).sort("created_at", 1).to_list(40)
    conv = await db.conversations.find_one({"_id": body.conversation_id})
    if not conv:
        raise HTTPException(404, "Conversa não encontrada")

    transcript_lines = []
    for m in msgs:
        role = "Cliente" if m["author"] == "customer" else ("Nota" if m["author"] == "note" else "Atendente")
        if m["author"] == "note":
            continue
        transcript_lines.append(f"{role}: {m['text']}")
    transcript = "\n".join(transcript_lines[-20:]) or "(sem mensagens ainda)"

    from emergentintegrations.llm.chat import LlmChat, UserMessage

    system = (
        "Você é um assistente de atendimento ao cliente brasileiro de uma empresa que atende via WhatsApp. "
        f"Gere exatamente 3 sugestões de resposta para o atendente em português do Brasil, com o tom '{body.tone}'. "
        "Seja objetivo, educado e humano. Nunca invente informações que não estejam na conversa. "
        "Retorne SOMENTE as 3 sugestões, uma por linha, prefixadas com '1.', '2.', '3.' — sem texto adicional."
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"suggest-{body.conversation_id}-{uuid.uuid4().hex[:8]}",
        system_message=system,
    ).with_model("openai", "gpt-5.4")

    try:
        reply = await chat.send_message(UserMessage(
            text=f"Cliente: {conv.get('customer_name','Cliente')}\n\nHistórico da conversa:\n{transcript}\n\nGere 3 sugestões agora."
        ))
    except Exception as e:
        log.exception("AI suggest failed")
        raise HTTPException(502, f"Falha ao gerar sugestões: {e}")

    # Parse 3 numbered lines
    lines = [l.strip() for l in str(reply).splitlines() if l.strip()]
    suggestions: List[str] = []
    for line in lines:
        cleaned = line
        for prefix in ("1.", "2.", "3.", "1)", "2)", "3)", "-", "*"):
            if cleaned.startswith(prefix):
                cleaned = cleaned[len(prefix):].strip()
                break
        if cleaned:
            suggestions.append(cleaned)
        if len(suggestions) == 3:
            break
    while len(suggestions) < 3:
        suggestions.append("Posso ajudar com mais alguma coisa?")
    return {"suggestions": suggestions[:3]}


# --------------------------- Metrics -----------------------------------------
@api.get("/metrics/overview")
async def metrics(user=Depends(current_user)):
    convs = await db.conversations.find({}).to_list(1000)
    total = len(convs)
    resolved = sum(1 for c in convs if c.get("status") == "resolved")
    in_progress = sum(1 for c in convs if c.get("status") == "in_progress")
    open_c = sum(1 for c in convs if c.get("status") == "open")
    resolution_rate = round((resolved / total) * 100, 1) if total else 0.0

    # Per attendant
    by_agent: dict = {}
    for c in convs:
        name = c.get("assigned_to_name") or "Não atribuído"
        by_agent[name] = by_agent.get(name, 0) + 1

    # Avg first response (mocked from first attendant msg vs first customer msg)
    first_response_seconds: List[float] = []
    for c in convs:
        ms = await db.messages.find({"conversation_id": c["_id"]}).sort("created_at", 1).to_list(50)
        first_cust = next((m for m in ms if m["author"] == "customer"), None)
        first_att = next((m for m in ms if m["author"] == "attendant"), None)
        if first_cust and first_att:
            try:
                dt = datetime.fromisoformat(first_att["created_at"]) - datetime.fromisoformat(first_cust["created_at"])
                if dt.total_seconds() > 0:
                    first_response_seconds.append(dt.total_seconds())
            except Exception:
                pass
    avg_first = round(sum(first_response_seconds) / len(first_response_seconds) / 60, 1) if first_response_seconds else 0.0

    # Peak hours (mock from last_message_at)
    buckets = [0] * 24
    for c in convs:
        try:
            h = datetime.fromisoformat(c.get("last_message_at", now_iso())).hour
            buckets[h] += 1
        except Exception:
            pass
    peak = [{"hour": f"{h:02d}h", "count": buckets[h]} for h in range(24)]

    return {
        "total": total,
        "open": open_c,
        "in_progress": in_progress,
        "resolved": resolved,
        "resolution_rate": resolution_rate,
        "avg_first_response_min": avg_first,
        "by_agent": [{"name": k, "count": v} for k, v in by_agent.items()],
        "peak_hours": peak,
    }


# --------------------------- Seed demo data ----------------------------------
DEMO_CUSTOMERS = [
    ("Ana Oliveira", "+55 (11) 98765-1122", "https://api.dicebear.com/7.x/avataaars/svg?seed=Ana"),
    ("Rafael Costa", "+55 (21) 99874-5533", "https://api.dicebear.com/7.x/avataaars/svg?seed=Rafael"),
    ("Juliana Martins", "+55 (31) 98123-7788", "https://api.dicebear.com/7.x/avataaars/svg?seed=Juliana"),
    ("Pedro Ferreira", "+55 (41) 99665-2211", "https://api.dicebear.com/7.x/avataaars/svg?seed=Pedro"),
    ("Camila Rocha", "+55 (85) 98112-3344", "https://api.dicebear.com/7.x/avataaars/svg?seed=Camila"),
]
DEMO_FIRST_MSG = [
    "Olá! Gostaria de saber o preço do plano premium, por favor.",
    "Boa tarde, meu pedido #4521 ainda não chegou. Pode verificar?",
    "Oi! Vocês fazem entrega para o interior de SP?",
    "Comprei ontem e o produto veio com defeito. Como faço para trocar?",
    "Vocês aceitam pagamento via Pix com desconto?",
]


async def seed_demo():
    if await db.conversations.count_documents({}) > 0:
        return
    now = datetime.now(timezone.utc)
    for i, (name, phone, avatar) in enumerate(DEMO_CUSTOMERS):
        cid = new_id()
        ts = (now - timedelta(minutes=5 * (len(DEMO_CUSTOMERS) - i))).isoformat()
        await db.conversations.insert_one({
            "_id": cid,
            "customer_name": name,
            "customer_phone": phone,
            "customer_avatar": avatar,
            "status": random.choice(["open", "in_progress", "open"]),
            "assigned_to": None,
            "assigned_to_name": None,
            "tags": random.choice([["vendas"], ["suporte"], [], ["vip"]]),
            "last_message": DEMO_FIRST_MSG[i],
            "last_message_at": ts,
            "unread": 1,
            "created_at": ts,
        })
        await db.messages.insert_one({
            "_id": new_id(),
            "conversation_id": cid,
            "author": "customer",
            "author_id": None,
            "author_name": name,
            "text": DEMO_FIRST_MSG[i],
            "created_at": ts,
        })

    defaults = [
        ("saudacao", "Saudação", "Olá! Tudo bem? Como posso te ajudar hoje?", "Saudações"),
        ("obrigado", "Agradecimento", "Agradecemos o seu contato! Caso precise de mais alguma coisa, é só chamar.", "Encerramento"),
        ("pix", "Pagamento Pix", "Nossa chave Pix é contato@suaempresa.com.br. Após o pagamento, envie o comprovante por aqui.", "Vendas"),
        ("prazo", "Prazo de entrega", "O prazo de entrega para sua região é de 3 a 5 dias úteis após a confirmação do pagamento.", "Logística"),
    ]
    for s, t, c, cat in defaults:
        await db.quick_replies.insert_one({
            "_id": new_id(),
            "shortcut": s,
            "title": t,
            "content": c,
            "category": cat,
            "created_at": now_iso(),
        })


INDEXES: dict[str, list[IndexModel]] = {
    "sessions": [IndexModel([("token", ASCENDING)], unique=True, name="token_unique")],
    "users": [IndexModel([("email", ASCENDING)], name="email_idx")],
    "conversations": [IndexModel([("last_message_at", DESCENDING)], name="last_msg_desc")],
    "messages": [
        IndexModel([("conversation_id", ASCENDING), ("created_at", ASCENDING)], name="conv_time"),
    ],
}


async def ensure_indexes():
    for col, models in INDEXES.items():
        for m in models:
            try:
                await db[col].create_indexes([m])
            except Exception as e:
                log.error("index %s.%s: %s", col, m.document.get("name"), e)


@app.on_event("startup")
async def startup():
    asyncio.create_task(ensure_indexes())
    await seed_demo()


@app.on_event("shutdown")
async def shutdown():
    client.close()


@api.get("/")
async def root():
    return {"service": "ZapFlow API", "version": "1.0"}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=[FRONTEND_URL] if FRONTEND_URL else ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)
