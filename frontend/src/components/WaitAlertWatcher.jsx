import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { playWaitAlertSound } from "@/lib/realtime";

// Every 20s: customers waiting longer than the limit ring an alarm for the whole team (once per wait).
export function WaitAlertWatcher() {
  const navigate = useNavigate();
  const seen = useRef(new Set());
  useEffect(() => {
    const check = () => api.get("/inbox/waiting").then((r) => {
      const fresh = r.data.items.filter((c) => !seen.current.has(`${c.id}|${c.waiting_since}`));
      r.data.items.forEach((c) => seen.current.add(`${c.id}|${c.waiting_since}`));
      window.dispatchEvent(new CustomEvent("pz-waiting", { detail: r.data }));
      if (!fresh.length) return;
      if (localStorage.getItem("pz-sound") !== "off") playWaitAlertSound();
      const first = fresh[0];
      toast.error(fresh.length === 1 ? `${first.name} está esperando há mais de ${r.data.minutes} min` : `${fresh.length} clientes esperando há mais de ${r.data.minutes} min`, {
        id: "wait-alert", duration: 10000,
        action: { label: "Abrir", onClick: () => navigate("/", { state: { open: first.id } }) },
      });
    }).catch(() => {});
    check();
    const t = setInterval(check, 20000);
    return () => clearInterval(t);
  }, [navigate]);
  return null;
}
