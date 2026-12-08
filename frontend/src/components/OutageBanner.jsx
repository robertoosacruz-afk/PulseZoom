import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";

// Reminds the whole team that customers are getting the "system problem" notice, so nobody forgets it on.
export function OutageBanner() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const load = () => api.get("/settings").then((r) => setOn(!!r.data.outage?.enabled)).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    window.addEventListener("pz-settings", load);
    return () => { clearInterval(t); window.removeEventListener("pz-settings", load); };
  }, []);
  if (!on) return null;
  return (
    <div data-testid="outage-banner" className="shrink-0 px-4 py-1.5 flex items-center justify-center gap-2 bg-amber-400 text-amber-950 text-xs font-semibold">
      <TriangleAlert className="h-3.5 w-3.5" /> Aviso de problema ligado: os clientes recebem a mensagem automática.
      <Link to="/configuracoes" data-testid="outage-banner-link" className="underline ml-1">Desligar</Link>
    </div>
  );
}
