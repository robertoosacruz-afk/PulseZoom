# Iteration 3: Contacts (Clientes) - CRUD, file import (.vcf/.csv), WhatsApp import guard, conversation rename
import re
import os
import uuid
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
FIX = Path(__file__).parent / "fixtures"
FIXTURE_KEYS = ["551112345678", "552133334444", "551188887777", "553199990000", "553132221111"]

CREATED_CONTACT_KEYS, CREATED_CONVS = set(), []


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.cookies.set("session_token", re.search(r"<!--QA_TOKEN-->(.*?)<!--/QA_TOKEN-->", Path("/app/memory/test_credentials.md").read_text(), re.S).group(1).strip())
    return sess


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    # main agent asked to delete manually imported fixture contacts
    mdb.contacts.delete_many({"phone_key": {"$in": FIXTURE_KEYS}})
    yield
    mdb.contacts.delete_many({"phone_key": {"$in": FIXTURE_KEYS + list(CREATED_CONTACT_KEYS)}})
    for cid in CREATED_CONVS:
        mdb.messages.delete_many({"conversation_id": cid})
        mdb.conversations.delete_one({"_id": cid})


def rnd_phone():
    n = uuid.uuid4().int % 10**8
    return f"+55 61 9{n:08d}"[:19]


def mk(s, **kw):
    body = {"name": "TEST_Cliente", "phone": rnd_phone(), **kw}
    r = s.post(f"{API}/contacts", json=body)
    if r.status_code == 200:
        CREATED_CONTACT_KEYS.add(r.json()["phone_key"])
    return r


# --- auth
def test_requires_auth():
    for m, u in [("get", "/contacts"), ("post", "/contacts"), ("get", "/contacts/by-phone?phone=1"),
                 ("post", "/contacts/import-whatsapp"), ("delete", "/contacts/x")]:
        r = getattr(requests, m)(f"{API}{u}")
        assert r.status_code == 401, (u, r.status_code)


# --- import
def test_import_vcf(s):
    with open(FIX / "test.vcf", "rb") as f:
        r = s.post(f"{API}/contacts/import", files={"file": ("test.vcf", f, "text/vcard")})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d == {"created": 3, "existing": 0, "invalid": 0, "total": 3}, d
    c = s.get(f"{API}/contacts/by-phone", params={"phone": "11912345678"}).json()
    assert c["name"] == "João Silva"
    m = s.get(f"{API}/contacts/by-phone", params={"phone": "+5511988887777"}).json()
    assert m["name"] == "Maria Teste"


def test_import_vcf_again_no_dup(s):
    with open(FIX / "test.vcf", "rb") as f:
        r = s.post(f"{API}/contacts/import", files={"file": ("test.vcf", f)})
    assert r.json() == {"created": 0, "existing": 3, "invalid": 0, "total": 3}


def test_import_google_csv(s):
    with open(FIX / "test.csv", "rb") as f:
        r = s.post(f"{API}/contacts/import", files={"file": ("test.csv", f, "text/csv")})
    d = r.json()
    # Carlos 2 numbers new; Ana's 11912345678 == João -> existing, NOT overwritten
    assert d == {"created": 2, "existing": 1, "invalid": 0, "total": 3}, d
    assert s.get(f"{API}/contacts/by-phone", params={"phone": "31999990000"}).json()["name"] == "Carlos Souza"
    assert s.get(f"{API}/contacts/by-phone", params={"phone": "1191234-5678"}).json()["name"] == "João Silva"


def test_import_semicolon_and_headerless(s):
    p1, p2 = rnd_phone(), rnd_phone()
    csv1 = f"Nome;Telefone\nTEST_Semi;{p1}\nTEST_Semi dup;{p1}\nTEST_bad;12\n".encode()
    r = s.post(f"{API}/contacts/import", files={"file": ("a.csv", csv1)})
    d = r.json()
    assert d["created"] == 1 and d["invalid"] == 1 and d["total"] == 1, d
    c = s.get(f"{API}/contacts/by-phone", params={"phone": p1}).json()
    CREATED_CONTACT_KEYS.add(c["phone_key"])
    assert c["name"] == "TEST_Semi"
    csv2 = f"TEST_Headless,{p2}\nTEST_H2,{rnd_phone()}\n".encode()
    r = s.post(f"{API}/contacts/import", files={"file": ("b.csv", csv2)})
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 2, r.json()
    c2 = s.get(f"{API}/contacts/by-phone", params={"phone": p2}).json()
    assert c2 and c2["name"] == "TEST_Headless"
    for it in s.get(f"{API}/contacts", params={"search": "TEST_H"}).json()["items"]:
        CREATED_CONTACT_KEYS.add(it["phone_key"])


def test_import_empty_422(s):
    r = s.post(f"{API}/contacts/import", files={"file": ("x.csv", b"")})
    assert r.status_code == 422
    r = s.post(f"{API}/contacts/import", files={"file": ("x.txt", b"hello world")})
    assert r.status_code == 422


def test_import_over_limit_413(s):
    lines = "\n".join(f"X{i},+1 202 {i:07d}" for i in range(10001))
    r = s.post(f"{API}/contacts/import", files={"file": ("big.csv", ("Name,Phone\n" + lines).encode())})
    assert r.status_code == 413, r.status_code
    assert mdb.contacts.count_documents({"phone_key": {"$regex": "^1202"}}) == 0


def test_import_whatsapp_not_connected(s):
    st = s.get(f"{API}/whatsapp/status").json()
    if st.get("connected") or st.get("status") == "connected":
        pytest.skip("WhatsApp connected")
    r = s.post(f"{API}/contacts/import-whatsapp")
    assert r.status_code == 409
    assert "Conecte o WhatsApp" in r.json()["detail"]


# --- CRUD
def test_create_and_get(s):
    r = mk(s, device="TV Box", app="XCIPTV", mac="aa:bb:cc:dd:ee:ff", key="TEST_KEY123", client_type="IPTV", has_cell_point=True)
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["mac"] == "AA:BB:CC:DD:EE:FF" and c["client_type"] == "IPTV" and c["has_cell_point"] is True
    assert "_id" not in c and isinstance(c["id"], str)
    lst = s.get(f"{API}/contacts", params={"search": "aa:bb:cc"}).json()
    assert any(i["id"] == c["id"] for i in lst["items"])
    lst = s.get(f"{API}/contacts", params={"search": "test_key123"}).json()
    assert any(i["id"] == c["id"] for i in lst["items"])
    lst = s.get(f"{API}/contacts", params={"client_type": "IPTV"}).json()
    assert all(i["client_type"] == "IPTV" for i in lst["items"]) and set(lst) >= {"items", "total", "page", "limit"}


def test_search_by_phone_digits(s):
    c = mk(s).json()
    digits = c["phone_key"][-6:]
    lst = s.get(f"{API}/contacts", params={"search": digits}).json()
    assert any(i["id"] == c["id"] for i in lst["items"])


def test_validation(s):
    assert mk(s, client_type="OTT").status_code == 422
    assert s.post(f"{API}/contacts", json={"name": "TEST_x"}).status_code == 422
    assert s.post(f"{API}/contacts", json={"phone": rnd_phone()}).status_code == 422
    assert mk(s, phone="12345678a").status_code in (200, 422)


def test_duplicate_phone_409(s):
    p = rnd_phone()
    assert mk(s, phone=p).status_code == 200
    # same number without 9th digit and without +55
    alt = p.replace("+55 ", "").replace(" 9", " ", 1)
    assert mk(s, phone=alt).status_code == 409


def test_update_and_conflict(s):
    a = mk(s, client_type="P2P").json()
    b = mk(s).json()
    r = s.put(f"{API}/contacts/{a['id']}", json={"name": "TEST_Upd", "phone": a["phone"], "client_type": "IPTV",
                                                 "has_cell_point": False, "mac": "ab", "device": "D", "app": "A", "key": "K"})
    assert r.status_code == 200, r.text
    g = s.get(f"{API}/contacts/by-phone", params={"phone": a["phone"]}).json()
    assert g["name"] == "TEST_Upd" and g["client_type"] == "IPTV" and g["has_cell_point"] is False and g["mac"] == "AB"
    r = s.put(f"{API}/contacts/{a['id']}", json={"name": "TEST_Upd", "phone": b["phone"]})
    assert r.status_code == 409
    r = s.put(f"{API}/contacts/nonexistent", json={"name": "TEST_x", "phone": rnd_phone()})
    assert r.status_code == 404


def test_delete(s):
    c = mk(s).json()
    assert s.delete(f"{API}/contacts/{c['id']}").status_code == 200
    assert s.get(f"{API}/contacts/by-phone", params={"phone": c["phone"]}).json() is None


def test_pagination(s):
    r = s.get(f"{API}/contacts", params={"page": 1, "limit": 2}).json()
    assert r["limit"] == 2 and len(r["items"]) <= 2
    assert s.get(f"{API}/contacts", params={"limit": 500}).status_code == 422


# --- conversation rename
def test_inbound_uses_contact_name_and_rename(s):
    p = rnd_phone()
    c = mk(s, name="TEST_Nome Agenda", phone=p).json()
    r = s.post(f"{API}/conversations/simulate", json={"text": "TEST_oi", "customer_name": "Outro", "customer_phone": p})
    assert r.status_code == 200, r.text
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    conv = mdb.conversations.find_one({"_id": cid})
    assert conv["customer_name"] == "TEST_Nome Agenda"
    s.put(f"{API}/contacts/{c['id']}", json={"name": "TEST_Renomeado", "phone": p})
    assert mdb.conversations.find_one({"_id": cid})["customer_name"] == "TEST_Renomeado"


def test_import_renames_conversation(s):
    p = rnd_phone()
    r = s.post(f"{API}/conversations/simulate", json={"text": "TEST_oi", "customer_name": "TEST_Sem nome", "customer_phone": p})
    cid = r.json()["conversation_id"]
    CREATED_CONVS.append(cid)
    r = s.post(f"{API}/contacts/import", files={"file": ("c.csv", f"Name,Phone\nTEST_Importado,{p}\n".encode())})
    assert r.json()["created"] == 1
    CREATED_CONTACT_KEYS.add(mdb.conversations.find_one({"_id": cid})["phone_key"])
    assert mdb.conversations.find_one({"_id": cid})["customer_name"] == "TEST_Importado"
