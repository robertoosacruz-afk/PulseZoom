# RCA — pulsezoom.online (equipe-zap-1) WhatsApp 401 "logged out from another device" after pairing

## Summary
Company `company_1` paired number `5522996101528` at 23:24:57 UTC (2026-12-21), authenticated 23:25:12, then was kicked by WhatsApp with `401 logged out from another device` at 23:26:04 (~67s later). Cause: **split-brain — two backend replicas simultaneously owned the WhatsApp connection for company_1** and both opened a whatsmeow socket on the same just-paired session. WhatsApp allows one socket per linked device and invalidated the session.

## Affected company
- company_id = `company_1` (legacy/default tenant).
- It is the ONLY tenant using the legacy GLOBAL lease key `wa_lease._id = "owner"` and `wa_connection._id = "singleton"`. Other tenants (71e4b28f…, b9006882…) use namespaced `<company>:owner` / `<company>:singleton` keys.
- wa_connection `_id: "singleton"` (company_1) → status `disconnected`, updated_at 23:26:05.081 (matches the 401).

## Evidence — logs (23:23–23:27 UTC)
Pod 2w2n2 (paired here):
- 23:24:39.888 & .925 [zapflow.wa] this replica now owns the WhatsApp connection
- 23:24:39.947 / 23:24:49.971 / 23:24:59.994 waiting for the previous replica to release the WhatsApp socket
- 23:24:57.757 [whatsmeow] Successfully paired 5522996101528:37@s.whatsapp.net
- 23:24:58.122 Got 515 code, reconnecting (normal post-pair)
- 23:25:11.786 WhatsApp session restored from storage
- 23:25:12.494 Successfully authenticated
- 23:25:16.258 / 23:25:25.338 WhatsApp session backed up
- 23:26:04.946 [whatsmeow] Got 401: logged out from another device connect failure, sending LoggedOut event and deleting session
- 23:26:04.950 <failure location="vll" reason="401"/>
- 23:26:10.436 this replica now owns the WhatsApp connection (re-acquire after logout)

Pod l7q7w (SECOND replica — the smoking gun):
- 23:24:42.595 [zapflow.wa] this replica now owns the WhatsApp connection  ← concurrent owner, 3s after 2w2n2
- 23:25:52 GET /api/releases/command 200 (polling / command consumer active on this replica too)

Absent in window (checked): "lost WhatsApp ownership", "start postponed", "rebuilding the client", 516 stream errors, outbox sends.

## Evidence — Mongo
wa_lease (snapshot):
- `owner` → company_1 → pod 0af71f5d60b54719a4d01c95a6a45ab1 → expires 23:32:45.648
- `71e4b28f…:owner` → pod 0af71f5d… → expires 23:32:45.984
- `b9006882…:owner` → pod fb91e8db3d3d4025984124e3cf52b309 → expires 23:32:48.202
Note: company_1 has only the single global `owner` doc, so the lease row itself cannot distinguish the two k8s replicas; the split-brain is proven by the two distinct pods' logs.

wa_commands (company_1, in/around window) — all recorded pod 0af71f5d…:
- start created 23:24:05.081 → done 23:24:39.889
- start created 23:24:39.973 → done 23:24:49.926 (back-to-back overlap with the prior)
- start created 23:25:52.184 → done 23:26:00.390 (4s before the 401)

wa_outbox: no sends in window; last sent 22:22 (pod ea23abec…); one failed 22:32:53; two future-dated queued (12-22). Not a contributor.

(qr_code / backup_path / secrets never read — excluded via projection.)

## Root cause
The legacy global single-owner lease (`"owner"`/`"singleton"`) for company_1 did not enforce mutual exclusion between the two replicas of this tier_2 deployment. After the 23:23:14 redeploy promoted two fresh replicas, both elected themselves WhatsApp owner for company_1 and both ran the `start` command-queue consumer, opening parallel whatsmeow sockets on the same freshly-paired session. WhatsApp permits one socket per linked device, so it invalidated the session → 401 "logged out from another device".

## Fixes
1. CODE (E1): Make WhatsApp owner election atomic and single-flighted for company_1.
   - Migrate company_1 off the legacy global keys (`wa_lease._id="owner"`, `wa_connection._id="singleton"`) onto the same namespaced `<company>:owner` scheme the other tenants use, OR fix the global-key path to use an atomic compare-and-set (pod identity + TTL) on lease acquire/renew.
   - Gate the `wa_commands` `start` consumer and the whatsmeow connect on CURRENT lease ownership, so a replica that is not the lease holder never opens a socket or runs `start`.
   - Ensure graceful handoff on rollout: new replica must wait for the old socket to fully release (the "waiting for the previous replica to release" path) before connecting, and never let a second live replica connect concurrently.
   - Cannot be reproduced in the eph sandbox (requires live WhatsApp + 2 replicas + prod DB) — diagnosed from logs + DB.
2. USER: The session for 5522996101528 was deleted by the 401, so the number must be re-paired (scan QR again) once the fix is deployed, then verify it stays connected past a redeploy.
