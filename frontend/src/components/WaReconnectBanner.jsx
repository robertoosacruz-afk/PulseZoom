import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Loader2 } from "lucide-react";

// App-wide strip shown while the paired WhatsApp number is reconnecting.
export const WaReconnectBanner = () => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => api.get("/whatsapp/connection")
      .then((r) => alive && setShow(!!r.data.paired && r.data.status === "reconnecting")).catch(() => {});
    check();
    const t = setInterval(check, 15000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!show) return null;
  return (
    <div data-testid="wa-reconnect-banner" role="status"
      className="shrink-0 flex items-center justify-center gap-2 px-3 py-1.5 text-xs bg-amber-500/15 border-b border-amber-500/30 text-amber-200">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      <span><b>WhatsApp reconectando…</b> As mensagens ficam na fila e saem assim que a conexão voltar.</span>
    </div>
  );
};
