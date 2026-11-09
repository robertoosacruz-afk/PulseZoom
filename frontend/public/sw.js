// Minimal service worker: makes Pulse Zoom installable; everything still comes live from the network.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><body style='background:#0A0D14;color:#cbd5e1;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0'><p>Sem conexão com a internet. Tente novamente.</p>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
