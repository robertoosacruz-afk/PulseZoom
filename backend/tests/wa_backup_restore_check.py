# Manual integration check: WhatsApp session backup/restore via Emergent Object Storage (run from /app/backend)
import asyncio
import os
import shutil
import sqlite3
import sys

sys.path.insert(0, "/app/backend")
from dotenv import load_dotenv  # noqa: E402

load_dotenv("/app/backend/.env")
from core import db  # noqa: E402
from wa_bridge import SESSION_PATH, WhatsAppBridge  # noqa: E402

ASIDE = SESSION_PATH + ".qa_aside"
results = []


def check(name, cond, extra=""):
    results.append((name, bool(cond)))
    print(("PASS" if cond else "FAIL"), name, extra)


async def main():
    orig = await db.wa_connection.find_one({"_id": "singleton"}) or {}
    print("orig state:", {k: v for k, v in orig.items() if k != "qr_code"})
    had_install = "install_id" in orig
    shutil.copy2(SESSION_PATH, ASIDE)
    b = WhatsAppBridge()
    try:
        # restore when file exists -> True, no download
        check("restore_with_local_file_returns_true", await b.restore_session() is True)

        # backup force
        await b.backup_session(force=True)
        st = await db.wa_connection.find_one({"_id": "singleton"})
        check("backup_path_set", st.get("backup_path", "").startswith("zapflow/wa-session/"), st.get("backup_path"))
        check("backup_path_has_install_id", st.get("install_id") and st["install_id"] in st.get("backup_path", ""))
        check("backup_at_set", bool(st.get("backup_at")))
        check("snapshot_removed", not os.path.exists(SESSION_PATH + ".snapshot"))
        first_at = st.get("backup_at")

        # unchanged file -> skip
        await asyncio.sleep(1.1)
        await b.backup_session()
        st2 = await db.wa_connection.find_one({"_id": "singleton"})
        check("unchanged_backup_skipped", st2.get("backup_at") == first_at)

        # delete local, paired False -> no restore
        os.remove(SESSION_PATH)
        await db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": False}})
        r = await b.restore_session()
        check("restore_paired_false_returns_false", r is False and not os.path.exists(SESSION_PATH))

        # paired True but no backup_path -> False
        bp = st2["backup_path"]
        await db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True}, "$unset": {"backup_path": ""}})
        r = await b.restore_session()
        check("restore_no_backup_path_returns_false", r is False and not os.path.exists(SESSION_PATH))

        # paired True + backup_path -> restore
        await db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": True, "backup_path": bp}})
        r = await b.restore_session()
        check("restore_success", r is True and os.path.exists(SESSION_PATH))
        check("restore_tmp_removed", not os.path.exists(SESSION_PATH + ".restore"))
        con = sqlite3.connect(SESSION_PATH)
        tables = [t[0] for t in con.execute("select name from sqlite_master where type='table'")]
        integ = con.execute("pragma integrity_check").fetchone()[0]
        con.close()
        check("restored_valid_sqlite_with_tables", len(tables) > 0 and integ == "ok", f"{len(tables)} tables, integrity={integ}")
        con = sqlite3.connect(ASIDE)
        otables = [t[0] for t in con.execute("select name from sqlite_master where type='table'")]
        con.close()
        check("restored_tables_match_original", sorted(tables) == sorted(otables))
    finally:
        shutil.move(ASIDE, SESSION_PATH)
        unset = {"backup_path": "", "backup_at": ""}
        if not had_install:
            unset["install_id"] = ""
        await db.wa_connection.update_one({"_id": "singleton"}, {"$set": {"paired": bool(orig.get("paired", False))}, "$unset": unset})
        fin = await db.wa_connection.find_one({"_id": "singleton"})
        print("final state:", {k: v for k, v in fin.items() if k != "qr_code"})
        print("session file present:", os.path.exists(SESSION_PATH))
    print(f"{sum(p for _, p in results)}/{len(results)} passed")


asyncio.run(main())
