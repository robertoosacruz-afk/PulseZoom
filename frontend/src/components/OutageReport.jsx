import { useCallback, useEffect, useState } from "react";
import { RefreshCw, BarChart3 } from "lucide-react";
import { api } from "@/lib/api";

const fmt = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

const Stat = ({ label, value, tone, testId }) => (
  <div className="rounded-lg bg-[#0A0D14]/60 border border-white/[0.06] px-3 py-2 min-w-[96px]">
    <p data-testid={testId} className={`text-lg font-bold tabular-nums ${tone}`}>{value}</p>
    <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
  </div>
);

function Round({ r, i }) {
  const pending = r.back_enabled && r.ended_at ? Math.max(r.back_total - r.back_sent - r.back_failed, 0) : 0;
  return (
    <div data-testid={`outage-round-${i}`} className="rounded-xl border border-white/[0.06] p-3">
      <p className="text-xs text-slate-400">
        {fmt(r.started_at)} {r.ended_at ? `até ${fmt(r.ended_at)}` : <span className="text-amber-300 font-semibold">· ligado agora</span>}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Stat testId={`outage-round-${i}-notified`} label="Receberam o aviso" value={r.notified} tone="text-amber-300" />
        {r.ended_at && (r.back_enabled
          ? <>
              <Stat testId={`outage-round-${i}-back`} label="Normalizado" value={r.back_sent} tone="text-emerald-300" />
              {r.back_failed > 0 && <Stat testId={`outage-round-${i}-failed`} label="Não entregue" value={r.back_failed} tone="text-rose-300" />}
              {pending > 0 && <Stat testId={`outage-round-${i}-pending`} label="Enviando" value={pending} tone="text-slate-300" />}
            </>
          : <p className="text-[11px] text-slate-500 self-center">Aviso de normalizado desligado nesta vez.</p>)}
      </div>
    </div>
  );
}

// How many customers got the problem notice and the "back to normal" message, per round.
export function OutageReport({ refreshKey }) {
  const [rounds, setRounds] = useState(null);
  const load = useCallback(() => api.get("/outage/report").then((r) => setRounds(r.data)).catch(() => setRounds([])), []);
  useEffect(() => { load(); }, [load, refreshKey]);
  return (
    <div data-testid="outage-report" className="mt-5 pt-4 border-t border-white/[0.06]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold flex items-center gap-2"><BarChart3 className="h-4 w-4 text-amber-300" /> Relatório do aviso</p>
        <button type="button" data-testid="outage-report-refresh" onClick={load} title="Atualizar" className="text-slate-500 hover:text-white">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-3 space-y-2">
        {rounds?.slice(0, 5).map((r, i) => <Round key={r.started_at} r={r} i={i} />)}
        {rounds?.length === 0 && <p data-testid="outage-report-empty" className="text-xs text-slate-500">O aviso ainda não foi usado.</p>}
      </div>
    </div>
  );
}
