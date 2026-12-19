import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { api } from "@/lib/api";

const dur = (s) => {
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600), m = Math.ceil((s % 3600) / 60);
  return h ? `${h}h ${m}min` : `${m} min`;
};

// Live bar for the current/last reminder run: how many went out and the time left.
export function ReminderProgress({ kick }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    let alive = true, timer;
    const tick = () => api.get("/gestao/reminders/progress").then((r) => {
      if (!alive) return;
      setP(r.data);
      timer = setTimeout(tick, r.data?.status === "running" ? 3000 : 20000);
    }).catch(() => { timer = setTimeout(tick, 20000); });
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [kick]);
  if (!p) return null;
  const running = p.status === "running";
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <div data-testid="greminder-progress" className="mt-3 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Send className={`h-3.5 w-3.5 ${running ? "text-emerald-400 animate-pulse" : "text-slate-500"}`} />
        <span data-testid="greminder-progress-title" className="font-semibold text-slate-200">
          {running ? "Enviando lembretes" : p.status === "stopped" ? "Envio interrompido" : "Último envio concluído"}
        </span>
        <span data-testid="greminder-progress-count" className="text-slate-400 tabular-nums">{p.done} de {p.total} cliente(s)</span>
        {running && <span data-testid="greminder-progress-eta" className="ml-auto text-emerald-300 tabular-nums">falta ~{dur(p.eta_s)}</span>}
        {!running && p.finished_at && <span className="ml-auto text-slate-500">{new Date(p.finished_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
      </div>
      <div className="mt-2 h-2 rounded-full bg-white/[0.06] overflow-hidden">
        <div data-testid="greminder-progress-bar" style={{ width: `${pct}%` }} className={`h-full rounded-full transition-[width] duration-700 ${running ? "bg-emerald-500" : "bg-slate-500"}`} />
      </div>
      <p data-testid="greminder-progress-stats" className="mt-1.5 text-[11px] text-slate-400">
        <span className="text-emerald-300">{p.sent} enviado(s)</span> · <span className="text-rose-300">{p.failed} com falha</span> · {p.skipped} pulado(s) (já avisados hoje, sem telefone ou bloqueados) · {pct}%
      </p>
    </div>
  );
}
