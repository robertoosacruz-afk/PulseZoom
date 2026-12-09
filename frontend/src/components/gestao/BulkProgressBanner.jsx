import { useEffect, useState } from "react";
import { Send, Square, X } from "lucide-react";
import { api } from "@/lib/api";

const SEEN = "gestao-bulk-seen";
const STATUS = { done: "Cobrança em massa concluída", stopped: "Cobrança em massa interrompida", interrupted: "Cobrança em massa interrompida (o sistema reiniciou)" };

// Keeps the bulk charge progress visible on the clients page, even after a reload.
export function BulkProgressBanner({ refresh }) {
  const [job, setJob] = useState(null);
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN));
  const load = () => api.get("/gestao/charge-bulk/latest").then((r) => setJob(r.data)).catch(() => {});
  useEffect(() => { load(); }, [refresh]);
  useEffect(() => {
    if (job?.status !== "running") return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [job?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!job || (job.status !== "running" && seen === job.id)) return null;
  const run = job.status === "running";
  const stop = () => api.post(`/gestao/charge-bulk/${job.id}/stop`).then(load);
  const dismiss = () => { localStorage.setItem(SEEN, job.id); setSeen(job.id); };
  return (
    <div data-testid="bulk-progress-banner" className={`mt-3 rounded-xl border p-3 ${run ? "border-emerald-500/30 bg-emerald-500/[0.06]" : "border-white/[0.08] bg-white/[0.03]"}`}>
      <div className="flex items-center gap-2 text-sm">
        <Send className={`h-4 w-4 ${run ? "text-emerald-300 animate-pulse" : "text-slate-400"}`} />
        <span className="flex-1 font-medium">{run ? "Cobrança em massa em andamento" : STATUS[job.status] || "Cobrança em massa"}</span>
        {run ? <button type="button" data-testid="bulk-banner-stop" onClick={stop} className="flex items-center gap-1 rounded-md border border-rose-500/40 px-2 py-1 text-xs text-rose-300 hover:bg-rose-500/10"><Square className="h-3 w-3" /> Parar</button>
          : <button type="button" data-testid="bulk-banner-dismiss" onClick={dismiss} className="text-slate-500 hover:text-slate-200"><X className="h-4 w-4" /></button>}
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-white/[0.06] overflow-hidden"><div className="h-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${(job.done / Math.max(1, job.total)) * 100}%` }} /></div>
      <p data-testid="bulk-banner-counts" className="mt-1.5 text-xs text-slate-400">
        {job.done} de {job.total} · <span className="text-emerald-300">{job.sent} enviadas</span>{job.failed ? <span className="text-rose-300"> · {job.failed} com falha</span> : null}{job.skipped ? ` · ${job.skipped} puladas` : ""}
      </p>
    </div>
  );
}
