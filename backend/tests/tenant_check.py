"""Two-company isolation check: moves qa-member into a test company, compares what each side sees, then restores it."""
import os
import sys

import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")
API = os.environ["REACT_APP_BACKEND_URL"] + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
lines = open("/tmp/tok.txt").read().split()
A = {"Authorization": "Bearer " + lines[2].split("=", 1)[1]}
B = {"Authorization": "Bearer " + lines[5].split("=", 1)[1]}
CID = "company_qa2"
member = mdb.users.find_one({"email": "qa-member+clerk_test@example.com"})
orig = {k: member.get(k) for k in ("company_id", "role", "status")}
mdb.companies.update_one({"_id": CID}, {"$set": {"company": "Empresa QA 2", "status": "trial", "email": "qa2@example.com", "created_at": "2026-01-01"}}, upsert=True)
mdb.users.update_one({"_id": member["_id"]}, {"$set": {"company_id": CID, "role": "admin", "status": "approved"}})
fails = []


def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name, info)
    if not ok:
        fails.append(name)


def j(r):
    try:
        return r.json()
    except Exception:
        return r.text


try:
    me = j(requests.get(f"{API}/auth/me", headers=B))
    check("me company", me.get("company_id") == CID and me.get("company_status") == "trial" and me.get("platform_owner") is False, me)
    for path in ["/contacts?limit=5", "/quick-replies", "/servers", "/links", "/lessons", "/banners", "/stickers", "/admin/users", "/team",
                 "/gestao/clients", "/gestao/products", "/gestao/sales", "/gestao/receivables", "/gestao/expenses", "/conversations"]:
        ra, rb = requests.get(API + path, headers=A), requests.get(API + path, headers=B)
        da, dbb = j(ra), j(rb)
        def n(d):
            if isinstance(d, list):
                return len(d)
            if isinstance(d, dict):
                for k in ("items", "clients", "contacts", "results", "data"):
                    if isinstance(d.get(k), list):
                        return len(d[k])
                return d.get("total", -1)
            return -1
        na, nb = n(da), n(dbb)
        ok = rb.status_code == 200 and (nb == 0 or (path in ("/admin/users", "/team") and nb == 1))
        check(f"B isolated {path}", ok, f"A={ra.status_code}:{na} B={rb.status_code}:{nb}")
    # B creates its own data; A must not see it
    qr = j(requests.post(f"{API}/quick-replies", headers=B, json={"shortcut": "qa2x", "title": "QA2", "content": "Só da empresa 2"}))
    a_qr = j(requests.get(f"{API}/quick-replies", headers=A))
    check("A doesn't see B quick reply", isinstance(a_qr, list) and not any(q.get("shortcut") == "qa2x" for q in a_qr), qr)
    gc = requests.post(f"{API}/gestao/clients", headers=B, json={"name": "Cliente QA2", "phone": "11999990000"})
    gcd = j(gc)
    check("B creates gestao client", gc.status_code in (200, 201), str(gcd)[:200])
    a_find = j(requests.get(f"{API}/gestao/clients", headers=A, params={"search": "Cliente QA2"}))
    check("A doesn't see B gestao client", "Cliente QA2" not in str(a_find))
    b_find = j(requests.get(f"{API}/gestao/clients", headers=B, params={"search": "Cliente QA2"}))
    check("B sees own gestao client", "Cliente QA2" in str(b_find))
    gid = gcd.get("id") if isinstance(gcd, dict) else None
    if gid:
        check("A can't open B client", requests.get(f"{API}/gestao/clients/{gid}", headers=A).status_code == 404)
    # gestao settings per company
    cats_b = requests.get(f"{API}/gestao/settings", headers=B)
    check("B gestao settings", cats_b.status_code == 200, cats_b.status_code)
    # cross-company access to A's data by id
    a_user = mdb.users.find_one({"email": "qa-admin+clerk_test@example.com"})
    check("B can't block A's user", requests.post(f"{API}/admin/users/{a_user['_id']}/status", headers=B, json={"status": "blocked"}).status_code == 404)
    f = mdb.files.find_one({"company_id": "company_1", "is_deleted": False})
    if f:
        check("B can't download A media", requests.get(f"{API}/media/{f['_id']}", headers=B).status_code == 404)
    ob_ = j(requests.get(f"{API}/onboarding", headers=B))
    check("B onboarding shown", ob_.get("show") is True and len(ob_.get("steps", [])) == 5, ob_)
    check("A onboarding hidden", j(requests.get(f"{API}/onboarding", headers=A)).get("show") is False)
    check("B not platform admin", requests.get(f"{API}/admin/companies", headers=B).status_code == 403)
    check("B not releases admin", requests.get(f"{API}/releases/admin/settings", headers=B).status_code in (403, 404))
    # cash register per company
    ob = requests.post(f"{API}/gestao/cash/open", headers=B, json={"opening_cents": 100})
    check("B opens own cash register", ob.status_code in (200, 201), str(j(ob))[:200])
    # suspension blocks access
    mdb.companies.update_one({"_id": CID}, {"$set": {"status": "suspended"}})
    r = requests.get(f"{API}/gestao/clients", headers=B)
    check("suspended -> 402", r.status_code == 402, r.status_code)
    me = j(requests.get(f"{API}/auth/me", headers=B))
    check("me shows suspended", me.get("company_status") == "suspended")
    check("A still works", requests.get(f"{API}/conversations", headers=A).status_code == 200)
finally:
    mdb.users.update_one({"_id": member["_id"]}, {"$set": orig})
    for col in ("quick_replies", "gestao_clients", "gestao_cash", "settings", "counters", "gestao_receivables"):
        mdb[col].update_many({"company_id": CID}, {"$set": {"company_id": "qa_removed_" + __import__("uuid").uuid4().hex[:6], "removed_at": "test"}})
    mdb.companies.update_one({"_id": CID}, {"$set": {"status": "checkout_error"}})
print("FAILS:", fails)
sys.exit(1 if fails else 0)
