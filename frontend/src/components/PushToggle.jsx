import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bell, BellOff } from "lucide-react";
import { api } from "@/lib/api";

const b64ToBytes = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// Turns phone/browser notifications for new customer messages on or off on this device.
export function PushToggle() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported()) return;
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setOn(!!s && Notification.permission === "granted")).catch(() => {});
  }, []);
  if (!supported()) return null;
  const enable = async () => {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return toast.error("Permita as notificações para o Pulse Zoom nas configurações do navegador.");
    const reg = await navigator.serviceWorker.ready;
    const { data } = await api.get("/push/key");
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.public_key) });
    await api.post("/push/subscribe", sub.toJSON());
    await api.post("/push/test");
    setOn(true); toast.success("Notificações ativadas neste aparelho");
  };
  const disable = async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await api.post("/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
    setOn(false); toast("Notificações desligadas neste aparelho");
  };
  const toggle = async () => {
    setBusy(true);
    try { on ? await disable() : await enable(); } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível mudar as notificações"); }
    setBusy(false);
  };
  return (
    <button type="button" data-testid="push-toggle" disabled={busy} onClick={toggle} title={on ? "Desligar notificações neste aparelho" : "Receber notificação de mensagem nova neste aparelho"}
      className={`w-full flex items-center justify-center md:justify-start gap-2 px-2 md:px-3 py-2 rounded-md text-xs transition-colors ${on ? "text-emerald-300 hover:bg-emerald-500/10" : "text-slate-400 hover:bg-white/[0.04]"}`}>
      {on ? <Bell className="h-4 w-4 shrink-0" /> : <BellOff className="h-4 w-4 shrink-0" />}
      <span className="hidden md:inline flex-1 text-left">{on ? "Notificações ativadas" : "Ativar notificações"}</span>
    </button>
  );
}
