# RCA — pulsezoom.online WhatsApp pairing never reaches "connected"

Run: 5b88dfeb-34e7-4bae-9f29-d9ceda28972e (active, success) · Deployment: equipe-zap-1 · frontend: cloudflare · tier_2 (Grow)

## Problem statement
User scans QR on /api/whatsapp pairing page, phone pairs successfully, but the site never flips to status "connected". Last deploy bumped neonize 0.10.0 -> 0.13.0.

## Verified facts (tool evidence)
1. **neonize == 0.13.0 CONFIRMED.** `backend/requirements.txt` in this run's source pins `neonize==0.13.0`.
2. **TWO backend replicas running CONFIRMED.** Tier is tier_2 (Grow): `replicas: 2, max_replicas: 2, hpa_enabled: false`. `get_pod_events` shows two pods (…-2w2n2 and …-l7q7w), both Running / ready, restart_count 0.
3. **WhatsApp "logged out from another device" after a successful pair — the direct cause.** Backend logs (active run) trace the pairing:
   - 23:24:39–23:24:42 — **multiple replicas simultaneously log `this replica now owns the WhatsApp connection`** (3 "now owns" lines across both pods) interleaved with `waiting for the previous replica to release the WhatsApp socket`. The ownership lease is NOT mutually exclusive.
   - 23:24:57.757 — `Successfully paired 5522996101528:37@s.whatsapp.net`
   - 23:24:58.122 — `Got 515 code, reconnecting...` (normal post-pair restart)
   - 23:25:12.494 — `Successfully authenticated`; 23:25:13.069 — `WhatsApp connected`
   - **23:26:04.946 — `Got 401: logged out from another device connect failure, sending LoggedOut event and deleting session`** followed by websocket EOF and `failure reason="401"`.
4. **DB confirms the drop.** `db.wa_connection` (qr_code/backup_path NOT read):
   - `_id: "singleton"` (company_1) — the freshly paired session: `paired:false, status:"disconnected", socket_pod:null, updated_at 2026-12-21T23:26:05` — i.e. it flipped to disconnected at the exact moment of the 401. This is the session that "never showed connected".
   - `_id: "71e4b28f-…:singleton"` — a DIFFERENT company/phone (+556592727875) that happened to win the race: `paired:true, status:"connected", socket_pod set, heartbeat_at 23:27:54` (healthy). So the symptom is intermittent and depends on which replica wins.
5. **neonize 0.13.0 API-break code bug (secondary).** Log: `/app/backend/wa_bridge.py:293: RuntimeWarning: coroutine 'GoCode.__getattr__.<locals>.fast_call' was never awaited`. Code read of `_socket_dead()` shows `alive = self.client.is_connected` used as a plain property. In neonize 0.13.0 that attribute is now a Go-backed async call (`fast_call`), so it returns an **un-awaited coroutine (always truthy)** → `_socket_dead()` effectively never returns True → the watchdog's socket-death detection and auto-reconnect/rebuild path is dead. Once a socket drops, state is not corrected back toward "connected".

## Root cause
The backend runs as **2 replicas** but the WhatsApp/whatsmeow session is strictly **single-socket per account**. The app's ownership lease is racy (both replicas log ownership at the same time), so a second socket connects with the same session right after pairing; WhatsApp responds with **"401 logged out from another device"** and deletes the session, so the just-paired connection is immediately torn down and the UI never reaches "connected". A second, independent defect introduced by the neonize 0.10→0.13 upgrade (`client.is_connected` is now async and is not awaited in `wa_bridge.py` `_socket_dead`) breaks socket-health detection and recovery.

## Suggested fixes
### Code (E1) — required, then redeploy
1. **Make WhatsApp ownership a true atomic single-owner lock.** Replace the current best-effort lease with an atomic DB lock (e.g. MongoDB findOneAndUpdate with a fenced token + TTL/heartbeat) so only ONE replica can ever hold/open the socket; the non-owner must never call `start()`/connect. This stops the "logged out from another device" collision.
2. **Fix the neonize 0.13.0 async API break.** In `wa_bridge.py` `_socket_dead()`, `self.client.is_connected` now returns a coroutine — `await` it (and audit other previously-sync neonize calls on the client for the same `fast_call`/await regression). Without this, socket-death detection and auto-recovery stay broken.
(Both are source fixes; the version pin was reproduced in an eph sandbox, the await bug is evidenced by the RuntimeWarning + code read.)

### User — operational mitigation
Because WhatsApp permits only one live socket per account and this tier runs 2 replicas, until the atomic-lock fix ships the backend should run as a **single replica**. This is not self-serve via tier (tier_2 fixes replicas=2); the user should decide and coordinate a single-replica configuration (via Emergent support) to immediately stop the cross-replica "logged out from another device" drops.
