# Iteration 21: share contact card (POST /contact-card) + document attachments
import os
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv, dotenv_values
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TOK = dotenv_values("/tmp/qa_tokens.env")
CREATED = []


def h(role="ADMIN"):
    return {"Authorization": f"Bearer {TOK[f'{role}_TOKEN']}"}


@pytest.fixture(scope="module")
def conv_id():
    r = requests.post(f"{API}/conversations/simulate", headers=h(),
                      json={"customer_name": "TEST_Cartao Teste", "text": "Oi, me passa um contato"})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED.append(cid)
    yield cid
    for c in CREATED:
        for m in mdb.messages.find({"conversation_id": c, "attachment.file_id": {"$exists": True}}):
            mdb.files.delete_one({"_id": m["attachment"]["file_id"]})
        mdb.wa_outbox.delete_many({"conversation_id": c})
        mdb.messages.delete_many({"conversation_id": c})
        mdb.presence.delete_many({"conv_id": c})
        mdb.conversations.delete_one({"_id": c})


# Contact card: auth
def test_contact_card_requires_auth(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/contact-card", json={"name": "A", "phone": "11987654321"})
    assert r.status_code == 401


# Contact card: 11-digit BR normalization, local delivery, persisted
def test_contact_card_br_11(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/contact-card", headers=h(),
                      json={"name": "  TEST_Ana Souza ", "phone": "(11) 98765-4321"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["contact"] == {"name": "TEST_Ana Souza", "phone": "+5511987654321"}
    assert d["delivery"] == "local"
    assert d["author"] == "attendant"
    assert d["text"] == "[Contato] TEST_Ana Souza · +5511987654321"
    assert "_id" not in d and isinstance(d["id"], str)
    msgs = requests.get(f"{API}/conversations/{conv_id}/messages", headers=h()).json()
    hit = [m for m in msgs if m["id"] == d["id"]]
    assert hit and hit[0]["contact"]["phone"] == "+5511987654321"
    conv = mdb.conversations.find_one({"_id": conv_id})
    assert conv["last_message"].startswith("[Contato] TEST_Ana Souza")
    assert conv["status"] == "in_progress"


# Contact card: 10-digit landline and already-international numbers
@pytest.mark.parametrize("phone,expected", [
    ("1133334444", "+551133334444"),
    ("+55 21 99999-8888", "+5521999998888"),
    ("011987654321", "+5511987654321"),
    ("+1 415 555 2671", "+14155552671"),
])
def test_contact_card_normalization(conv_id, phone, expected):
    r = requests.post(f"{API}/conversations/{conv_id}/contact-card", headers=h("MEMBER"),
                      json={"name": "TEST_Norm", "phone": phone})
    assert r.status_code == 200, r.text
    assert r.json()["contact"]["phone"] == expected


# Contact card: validation
def test_contact_card_short_phone_422(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/contact-card", headers=h(), json={"name": "X", "phone": "123"})
    assert r.status_code == 422


def test_contact_card_non_digit_phone_rejected(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/contact-card", headers=h(), json={"name": "X", "phone": "abcdefg"})
    assert r.status_code in (400, 422)


def test_contact_card_empty_name_422(conv_id):
    r = requests.post(f"{API}/conversations/{conv_id}/contact-card", headers=h(), json={"name": "", "phone": "11987654321"})
    assert r.status_code == 422


def test_contact_card_unknown_conv_404():
    r = requests.post(f"{API}/conversations/doesnotexist123/contact-card", headers=h(),
                      json={"name": "X", "phone": "11987654321"})
    assert r.status_code == 404


# Contact card: no outbox job for simulated conv
def test_no_outbox_for_simulated(conv_id):
    assert mdb.wa_outbox.count_documents({"conversation_id": conv_id}) == 0


# Document upload via existing attachments endpoint
def test_document_pdf_upload(conv_id):
    pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
    r = requests.post(f"{API}/conversations/{conv_id}/attachments", headers=h(),
                      files={"file": ("TEST_contrato.pdf", pdf, "application/pdf")}, data={"caption": ""})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["attachment"]["kind"] == "document"
    assert d["attachment"]["filename"] == "TEST_contrato.pdf"
    assert d["delivery"] == "local"
