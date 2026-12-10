import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import { api } from "@/lib/api";

// Metrics page: who already reached today's team goal.
export function GoalTeamCard() {
  const [team, setTeam] = useState(null);
  useEffect(() => { api.get("/metrics/goals").then((r) => setTeam(r.data.team)).catch(() => setTeam([])); }, []);
  if (!team) return null;
  return (
    <div data-testid="metrics-goals" className="mt-6 bg-[#111622]/90 border border-white/[0.08] rounded-xl p-6">
      <h3 className="font-semibold flex items-center gap-2"><Trophy className="h-4 w-4 text-amber-300" /> Meta do dia da equipe</h3>
      {team.length === 0 ? <p className="mt-3 text-sm text-slate-500">Ninguém respondeu contatos hoje ainda.</p> : (
        <div className="mt-3 divide-y divide-white/[0.05]">
          {team.map((a) => (
            <div key={a.name} data-testid={`metrics-goal-${a.name}`} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="flex-1 truncate font-medium">{a.name}</span>
              {a.checks.map((c) => <span key={c.key} className={`text-[11px] tabular-nums rounded-full px-2 py-0.5 ${c.ok ? "bg-emerald-500/15 text-emerald-300" : "bg-white/[0.05] text-slate-400"}`}>{c.value}</span>)}
              {a.met ? <span className="flex items-center gap-1 text-xs font-bold text-amber-300"><Trophy className="h-3.5 w-3.5" /> Batida</span> : <span className="text-xs text-slate-500 w-14 text-right">{a.checks.filter((c) => c.ok).length}/{a.checks.length}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
