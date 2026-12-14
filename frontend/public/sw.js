// Minimal service worker: makes Pulse Zoom installable; everything still comes live from the network.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><body style='background:#0A0D14;color:#cbd5e1;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0'><p>Sem conexão com a internet. Tente novamente.</p>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});

// Web Push: new customer message → phone notification; tap opens the conversation.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Pulse Zoom", {
    body: d.body || "Nova mensagem", icon: "/logo192.png", badge: "/logo192.png", tag: d.tag, renotify: true, data: { url: d.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const w = list.find((c) => c.url.startsWith(self.location.origin));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
