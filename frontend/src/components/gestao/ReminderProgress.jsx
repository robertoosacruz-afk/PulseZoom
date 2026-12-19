import { useEffect, useState } from "react";
import { Send, Pause, Play, Square } from "lucide-react";
import { toast } from "sonner";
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
      timer = setTimeout(tick, ["running", "paused"].includes(r.data?.status) ? 3000 : 20000);
    }).catch(() => { timer = setTimeout(tick, 20000); });
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [kick]);
  const control = (action) => {
    if (action === "cancel" && !window.confirm("Cancelar o envio? Os clientes que faltam não recebem o lembrete de hoje.")) return;
    api.post(`/gestao/reminders/progress/${action}`).then((r) => { setP((x) => ({ ...x, status: r.data.status })); toast.success({ pause: "Envio pausado", resume: "Envio continuando", cancel: "Envio cancelado" }[action]); })
      .catch((e) => toast.error(e.response?.data?.detail || "Não foi possível"));
  };
  if (!p) return null;
  const paused = p.status === "paused";
  const running = p.status === "running" || paused;
  const btn = "h-7 rounded-md border px-2.5 text-[11px] inline-flex items-center gap-1 transition-colors";
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <div data-testid="greminder-progress" className="mt-3 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Send className={`h-3.5 w-3.5 ${running ? "text-emerald-400 animate-pulse" : "text-slate-500"}`} />
        <span data-testid="greminder-progress-title" className="font-semibold text-slate-200">
          {paused ? "Envio pausado" : running ? "Enviando lembretes" : p.status === "stopped" ? "Envio interrompido" : p.status === "cancelled" ? "Envio cancelado" : "Último envio concluído"}
        </span>
        <span data-testid="greminder-progress-count" className="text-slate-400 tabular-nums">{p.done} de {p.total} cliente(s)</span>
        {running && <span data-testid="greminder-progress-eta" className="ml-auto text-emerald-300 tabular-nums">falta ~{dur(p.eta_s)}{paused ? " (parado)" : ""}</span>}
        {!running && p.finished_at && <span className="ml-auto text-slate-500">{new Date(p.finished_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
      </div>
      <div className="mt-2 h-2 rounded-full bg-white/[0.06] overflow-hidden">
        <div data-testid="greminder-progress-bar" style={{ width: `${pct}%` }} className={`h-full rounded-full transition-[width] duration-700 ${paused ? "bg-amber-400" : running ? "bg-emerald-500" : "bg-slate-500"}`} />
      </div>
      {running && (
        <div className="mt-2 flex flex-wrap gap-2">
          {paused
            ? <button type="button" data-testid="greminder-resume" onClick={() => control("resume")} className={`${btn} border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10`}><Play className="h-3.5 w-3.5" /> Continuar</button>
            : <button type="button" data-testid="greminder-pause" onClick={() => control("pause")} className={`${btn} border-amber-500/40 text-amber-300 hover:bg-amber-500/10`}><Pause className="h-3.5 w-3.5" /> Pausar</button>}
          <button type="button" data-testid="greminder-cancel" onClick={() => control("cancel")} className={`${btn} border-rose-500/40 text-rose-300 hover:bg-rose-500/10`}><Square className="h-3.5 w-3.5" /> Cancelar</button>
        </div>
      )}
      <p data-testid="greminder-progress-stats" className="mt-1.5 text-[11px] text-slate-400">
        <span className="text-emerald-300">{p.sent} enviado(s)</span> · <span className="text-rose-300">{p.failed} com falha</span> · {p.skipped} pulado(s) (já avisados hoje, sem telefone ou bloqueados) · {pct}%
      </p>
    </div>
  );
}
