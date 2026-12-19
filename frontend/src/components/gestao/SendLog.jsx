import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";

const STATE = { queued: "Na fila", sent: "Enviada", delivered: "Entregue", read: "Lida", played: "Lida", failed: "Falhou", local: "Sem WhatsApp" };
const when = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// Financeiro > Envios: every automatic message and whether it went out.
export function SendLog() {
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState(null);
  const load = () => api.get("/gestao/send-log", { params: { status } }).then((r) => setRows(r.data)).catch(() => setRows([]));
  useEffect(() => { setRows(null); load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const fails = (rows || []).filter((r) => !r.ok).length;
  return (
    <div data-testid="gsend-log">
      <div className="flex flex-wrap items-center gap-2">
        {[["all", "Todas"], ["sent", "Enviadas"], ["failed", "Com falha"]].map(([k, l]) => (
          <button key={k} type="button" data-testid={`gsend-filter-${k}`} onClick={() => setStatus(k)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${status === k ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{l}</button>
        ))}
        <button type="button" data-testid="gsend-refresh" onClick={load} title="Atualizar" className="ml-auto text-slate-400 hover:text-slate-200"><RefreshCw className="h-4 w-4" /></button>
      </div>
      {status === "all" && rows && fails > 0 && <p data-testid="gsend-fail-count" className="mt-3 text-xs text-rose-300">{fails} mensagem(ns) com falha na lista.</p>}
      <div className="mt-3 rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {rows === null && <p className="p-4 text-sm text-slate-500">Carregando…</p>}
        {rows?.length === 0 && <p data-testid="gsend-empty" className="p-4 text-sm text-slate-500">Nenhum envio registrado ainda.</p>}
        {(rows || []).map((r) => (
          <div key={r.id} data-testid={`gsend-row-${r.id}`} className="px-4 py-3 flex items-center gap-3 text-sm">
            {r.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" /> : <XCircle className="h-4 w-4 text-rose-400 shrink-0" />}
            <div className="flex-1 min-w-0">
              <p className="truncate"><span className="font-medium">{r.client_name || "Cliente"}</span>{r.phone && <span className="text-slate-500"> · {r.phone}</span>}</p>
              <p className="text-[11px] text-slate-400 truncate">{r.kind} · {when(r.at)}{r.error ? ` · ${r.error}` : ""}</p>
            </div>
            <span data-testid={`gsend-status-${r.id}`} className={`text-[11px] font-semibold ${r.ok ? "text-emerald-300" : "text-rose-300"}`}>{STATE[r.delivery] || r.delivery}</span>
            {r.conversation_id && <Link to="/" state={{ open: r.conversation_id }} data-testid={`gsend-open-${r.id}`} className="text-[11px] text-sky-300 hover:underline">Abrir chat</Link>}
          </div>
        ))}
      </div>
    </div>
  );
}
