import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useLiveEvents, playNewClientSound } from "@/lib/realtime";

// Rings a chime for the whole team and shows a toast when someone lands in "Novos clientes".
export function NewClientWatcher() {
  const navigate = useNavigate();
  const seen = useRef(null);
  const timer = useRef(null);
  const check = () => api.get("/conversations", { params: { status: "new", assigned: "all" } }).then((r) => {
    const fresh = seen.current ? r.data.filter((c) => !seen.current.has(c.id)) : [];
    seen.current = new Set(r.data.map((c) => c.id));
    if (!fresh.length) return;
    if (localStorage.getItem("pz-sound") !== "off") playNewClientSound();
    const first = fresh[0];
    toast(fresh.length === 1 ? `Novo cliente: ${first.customer_name}` : `${fresh.length} novos clientes chegaram`, {
      id: "new-client-alert", duration: 12000, className: "new-client-toast",
      description: fresh.length === 1 ? (first.last_message || "").slice(0, 80) : "Veja em Novos clientes",
      action: { label: "Abrir", onClick: () => navigate("/", { state: { open: first.id } }) },
    });
  }).catch(() => {});
  useLiveEvents((ev) => {
    if (ev.kind !== "message" && ev.kind !== "update") return;
    clearTimeout(timer.current);
    timer.current = setTimeout(check, 400);
  });
  useEffect(() => {
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
