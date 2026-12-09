import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { api } from "@/lib/api";

const PERIODS = [["today", "Hoje"], ["week", "7 dias"], ["month", "30 dias"]];

// Response time per customer contact, split by the attendant who answered.
export function ResponseTimeCard() {
  const [period, setPeriod] = useState("today");
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); api.get("/metrics/response", { params: { period } }).then((r) => setD(r.data)).catch(() => {}); }, [period]);
  const tone = (m) => (d && m > d.alert_minutes ? "text-rose-300" : "text-emerald-300");
  return (
    <div data-testid="metrics-response" className="mt-8 bg-[#111622]/90 border border-white/[0.08] rounded-xl p-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h3 className="font-semibold flex items-center gap-2"><Timer className="h-4 w-4 text-amber-400" /> Tempo de resposta por contato</h3>
        <div className="flex gap-1 bg-[#0B0E14] p-1 rounded-lg border border-white/[0.06]">
          {PERIODS.map(([k, l]) => <button key={k} type="button" data-testid={`metrics-period-${k}`} onClick={() => setPeriod(k)}
            className={`text-xs px-3 py-1 rounded-md ${period === k ? "bg-emerald-500/15 text-emerald-300 font-semibold" : "text-slate-400 hover:text-slate-200"}`}>{l}</button>)}
        </div>
      </div>
      {!d ? <p className="mt-4 text-sm text-slate-500">Carregando…</p> : (
        <>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[["Tempo médio", `${d.avg_min} min`, tone(d.avg_min), "avg"], ["Respostas", d.responses, "text-slate-100", "count"],
              [`Acima de ${d.alert_minutes} min`, d.slow, d.slow ? "text-rose-300" : "text-slate-100", "slow"], ["Esperando agora", d.waiting, d.waiting ? "text-amber-300" : "text-slate-100", "waiting"]].map(([l, v, c, id]) => (
              <div key={id} data-testid={`metrics-response-${id}`} className="rounded-lg border border-white/[0.06] p-3">
                <p className="text-[11px] text-slate-400 uppercase tracking-wider">{l}</p><p className={`mt-1 text-2xl font-extrabold ${c}`}>{v}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 divide-y divide-white/[0.05]">
            {d.by_agent.length === 0 && <p className="text-sm text-slate-500 py-3">Nenhuma resposta neste período.</p>}
            {d.by_agent.map((a) => (
              <div key={a.name} data-testid={`metrics-agent-${a.name}`} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="flex-1 truncate font-medium">{a.name}</span>
                <span className="text-xs text-slate-400 tabular-nums">{a.responses} resp.</span>
                <span className="text-xs text-slate-400 tabular-nums w-24 text-right">pior {a.max_min} min</span>
                <span className={`text-xs tabular-nums w-24 text-right ${a.slow ? "text-rose-300" : "text-slate-500"}`}>{a.slow} acima</span>
                <span className={`font-bold tabular-nums w-20 text-right ${tone(a.avg_min)}`}>{a.avg_min} min</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-slate-500">Conta o tempo entre a mensagem do cliente e a primeira resposta de uma pessoa, a cada novo contato. Saudação e mensagens automáticas não contam. Ordenado do mais lento para o mais rápido.</p>
        </>
      )}
    </div>
  );
}
