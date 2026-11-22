import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BarChart3, Megaphone, Pause, Play, X } from "lucide-react";
import { BroadcastReport } from "@/components/BroadcastReport";
import { toast } from "sonner";

const LABEL = { running: "Enviando", paused: "Pausado", done: "Concluído", cancelled: "Cancelado" };
const TONE = { running: "text-emerald-300", paused: "text-amber-300", done: "text-slate-400", cancelled: "text-rose-300" };

const Row = ({ b, onAction, onReport }) => {
  const done = b.sent + b.failed;
  const pct = b.total ? Math.round((done / b.total) * 100) : 0;
  return (
    <div data-testid={`broadcast-row-${b.id}`} className="rounded-xl border border-white/[0.06] bg-[#0E121B] p-3 space-y-2">
      <div className="flex items-center gap-2">
        <Megaphone className="h-4 w-4 text-amber-300 shrink-0" />
        <p className="text-sm font-medium truncate flex-1">{b.banner_title}</p>
        <span data-testid={`broadcast-status-${b.id}`} className={`text-xs ${TONE[b.status]}`}>{LABEL[b.status]}</span>
      </div>
      <Progress value={pct} className="h-2 bg-white/[0.06]" />
      <div className="flex items-center gap-3 text-xs text-slate-400 flex-wrap">
        <span data-testid={`broadcast-sent-${b.id}`}><b className="text-emerald-300">{b.sent}</b> enviados</span>
        <span data-testid={`broadcast-failed-${b.id}`}><b className="text-rose-300">{b.failed}</b> falhas</span>
        <span data-testid={`broadcast-left-${b.id}`}><b className="text-slate-200">{b.pending + b.paused}</b> restantes</span>
        <span className="text-slate-500">de {b.total}</span>
        <span className="ml-auto flex gap-1.5">
          <Button data-testid={`broadcast-report-${b.id}`} size="sm" variant="ghost" onClick={() => onReport(b.id)} className="h-7 text-slate-300"><BarChart3 className="h-3.5 w-3.5 mr-1" /> Relatório</Button>
          {b.status === "running" && <Button data-testid={`broadcast-pause-${b.id}`} size="sm" variant="outline" onClick={() => onAction(b, "pause")} className="h-7 bg-transparent border-white/[0.08]"><Pause className="h-3.5 w-3.5 mr-1" /> Pausar</Button>}
          {b.status === "paused" && <Button data-testid={`broadcast-resume-${b.id}`} size="sm" onClick={() => onAction(b, "resume")} className="h-7 bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Play className="h-3.5 w-3.5 mr-1" /> Continuar</Button>}
          {(b.status === "running" || b.status === "paused") && <Button data-testid={`broadcast-cancel-${b.id}`} size="sm" variant="ghost" onClick={() => onAction(b, "cancel")} className="h-7 text-rose-300 hover:text-rose-200"><X className="h-3.5 w-3.5 mr-1" /> Cancelar</Button>}
        </span>
      </div>
    </div>
  );
};

// Recent bulk sends with live progress (refreshes every 3 s while one is running).
export const BroadcastProgress = ({ refreshKey }) => {
  const [items, setItems] = useState([]);
  const [report, setReport] = useState(null);
  const load = useCallback(() => api.get("/broadcasts").then((r) => setItems(r.data)).catch(() => {}), []);
  useEffect(() => { load(); }, [load, refreshKey]);
  const active = items.some((b) => b.status === "running");
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [active, load]);

  const onAction = async (b, action) => {
    if (action === "cancel" && !window.confirm("Cancelar o restante do envio? Quem ainda não recebeu fica sem o banner.")) return;
    try { await api.post(`/broadcasts/${b.id}/${action}`); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível alterar o envio"); }
  };

  if (!items.length) return null;
  return (
    <section data-testid="broadcast-progress" className="mb-8 space-y-2">
      <h2 className="text-sm font-semibold text-slate-300">Envios em massa</h2>
      {items.slice(0, 5).map((b) => <Row key={b.id} b={b} onAction={onAction} onReport={setReport} />)}
      <BroadcastReport broadcastId={report} onOpenChange={(o) => !o && setReport(null)} />
    </section>
  );
};
