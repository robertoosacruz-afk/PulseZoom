import { useEffect, useState } from "react";
import { Trophy, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { AgentAvatar } from "@/components/AgentAvatar";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const shift = (ym, d) => { const [y, m] = ym.split("-").map(Number); const t = new Date(y, m - 1 + d, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`; };
const MEDAL = ["text-amber-300", "text-slate-300", "text-orange-400"];

// Monthly team ranking: attendants' photos ordered by atendimentos fechados.
export function TeamRanking() {
  const [month, setMonth] = useState("");
  const [d, setD] = useState(null);
  useEffect(() => { api.get("/metrics/ranking", { params: { month } }).then((r) => setD(r.data)).catch(() => {}); }, [month]);
  if (!d) return null;
  const [y, m] = d.month.split("-").map(Number);
  const max = Math.max(1, ...d.rows.map((r) => r.closed));
  return (
    <section data-testid="team-ranking" className="mt-8 bg-[#111622]/90 border border-amber-400/20 rounded-xl p-6">
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <h3 className="font-semibold flex items-center gap-2 flex-1"><Trophy className="h-4 w-4 text-amber-300" /> Ranking da equipe</h3>
        <button type="button" data-testid="ranking-prev" onClick={() => setMonth(shift(d.month, -1))} className="h-8 w-8 grid place-items-center rounded-md border border-white/[0.08] hover:bg-white/[0.05]"><ChevronLeft className="h-4 w-4" /></button>
        <span data-testid="ranking-month" className="text-sm w-32 text-center">{MONTHS[m - 1]} {y}</span>
        <button type="button" data-testid="ranking-next" disabled={d.month >= d.current} onClick={() => setMonth(shift(d.month, 1))} className="h-8 w-8 grid place-items-center rounded-md border border-white/[0.08] hover:bg-white/[0.05] disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
        <span data-testid="ranking-total" className="text-xs font-semibold text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-full px-2.5 py-0.5">{d.total} fechados</span>
      </div>
      {d.rows.length === 0 && <p className="text-xs text-slate-500">Nenhum atendente na equipe.</p>}
      <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {d.rows.map((r, i) => (
          <li key={r.id} data-testid={`ranking-row-${r.id}`} className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${i === 0 && r.closed > 0 ? "border-amber-400/40 bg-amber-400/[0.06]" : "border-white/[0.06] bg-[#0A0D14]/60"}`}>
            <span className={`w-5 text-sm font-bold ${r.closed ? MEDAL[i] || "text-slate-500" : "text-slate-600"}`}>{i + 1}º</span>
            <AgentAvatar userId={r.id} name={r.name || r.email} picture={r.picture} className="h-11 w-11" champion={i === 0 && r.closed > 0} testId={`ranking-avatar-${r.id}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm truncate">{r.name || r.email}</p>
              {i === 0 && r.closed > 0 && <p data-testid="ranking-champion-label" className="text-[10px] font-semibold text-amber-300">{d.month < d.current ? "Atendente do mês" : "Liderando o mês"}</p>}
              <div className="h-1.5 mt-1.5 bg-white/[0.05] rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-amber-400 to-emerald-400" style={{ width: `${(r.closed / max) * 100}%` }} /></div>
            </div>
            <span data-testid={`ranking-count-${r.id}`} className="font-mono font-bold text-emerald-300">{r.closed}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
