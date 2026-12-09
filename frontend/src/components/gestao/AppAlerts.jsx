import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MonitorSmartphone } from "lucide-react";
import { api } from "@/lib/api";
import { fmtDate } from "@/components/gestao/shared";

const when = (d) => (d < 0 ? `venceu há ${-d} dia(s)` : d === 0 ? "vence hoje" : `vence em ${d} dia(s)`);

// Dashboard panel: clients whose app expires in the next 3 days (or already expired). Nothing is sent to the client.
export function AppAlerts() {
  const [items, setItems] = useState(null);
  useEffect(() => { api.get("/gestao/app-alerts").then((r) => setItems(r.data)).catch(() => setItems([])); }, []);
  if (!items?.length) return null;
  return (
    <div data-testid="gestao-app-alerts" className="mt-5 rounded-2xl border border-amber-400/25 bg-amber-400/[0.05] p-4">
      <p className="text-sm font-semibold flex items-center gap-2"><MonitorSmartphone className="h-4 w-4 text-amber-300" /> Aplicativos vencendo <span className="text-xs text-slate-400 font-normal">({items.length}) · próximos 3 dias e vencidos</span></p>
      <div className="mt-2 divide-y divide-white/[0.05] max-h-64 overflow-y-auto">
        {items.map((c) => (
          <Link key={c.id} to={`/gestao/clientes?abrir=${c.id}`} data-testid={`gestao-app-alert-${c.id}`} className="flex items-center gap-3 py-2 text-xs hover:text-emerald-300">
            <span className="flex-1 min-w-0 truncate"><span className="font-medium text-slate-200">{c.name}</span> <span className="text-slate-500">· {[c.app, c.device].filter(Boolean).join(" · ")}</span></span>
            <span className={`shrink-0 tabular-nums ${c.days < 0 ? "text-rose-300" : "text-amber-300"}`}>{fmtDate(c.app_due)} · {when(c.days)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
