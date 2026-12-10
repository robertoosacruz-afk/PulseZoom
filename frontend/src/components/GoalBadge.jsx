import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Trophy, Target } from "lucide-react";
import { api } from "@/lib/api";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export const GoalChecks = ({ checks, testPrefix }) => (
  <div className="space-y-2">
    {checks.map((c) => (
      <div key={c.key} data-testid={`${testPrefix}-${c.key}`}>
        <div className="flex justify-between text-[11px]"><span className="text-slate-400">{c.label}</span><span className={c.ok ? "text-emerald-300 font-semibold" : "text-slate-300"}>{c.value}{c.ok ? " ✓" : ""}</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-white/[0.06] overflow-hidden"><div className={`h-full ${c.ok ? "bg-emerald-500" : "bg-amber-400"}`} style={{ width: `${Math.round(c.progress * 100)}%` }} /></div>
      </div>
    ))}
  </div>
);

// Sidebar: the attendant's goal for today; turns into a gold badge (and celebrates once) when every goal is reached.
export function GoalBadge() {
  const [g, setG] = useState(null);
  const was = useRef(null);
  useEffect(() => {
    const load = () => api.get("/metrics/goals").then((r) => {
      const me = r.data.me;
      const key = `pz-goal-${new Date().toDateString()}`;
      if (me.met && was.current === false && !localStorage.getItem(key)) {
        localStorage.setItem(key, "1");
        toast.success("Meta do dia batida! Parabéns pelo atendimento rápido.", { icon: "🏆", duration: 8000 });
      }
      was.current = me.met;
      setG(me);
    }).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  if (!g || !g.checks.length) return null;
  const done = g.checks.filter((c) => c.ok).length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="goal-badge" data-met={g.met ? "true" : "false"} title="Minha meta do dia"
          className={`w-full flex items-center justify-center md:justify-start gap-2 px-2 py-2 mb-1 rounded-lg text-xs font-semibold transition-colors ${g.met ? "bg-amber-400/15 text-amber-300 hover:bg-amber-400/25 ring-1 ring-amber-400/40" : "text-slate-300 hover:bg-white/[0.04]"}`}>
          {g.met ? <Trophy className="h-4 w-4 shrink-0" /> : <Target className="h-4 w-4 shrink-0 text-emerald-400" />}
          <span className="hidden md:inline flex-1 text-left">{g.met ? "Meta batida!" : "Meta do dia"}</span>
          <span data-testid="goal-badge-count" className="hidden md:inline text-[10px] text-slate-400">{done}/{g.checks.length}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="right" align="end" data-testid="goal-popover" className="w-72 bg-[#111622] border-white/[0.08] text-slate-100">
        <p className="text-sm font-semibold mb-1 flex items-center gap-2">{g.met ? <><Trophy className="h-4 w-4 text-amber-300" /> Meta do dia batida!</> : "Minha meta de hoje"}</p>
        <p className="text-[11px] text-slate-500 mb-3">{g.responses} contato(s) respondido(s) hoje</p>
        <GoalChecks checks={g.checks} testPrefix="goal-check" />
      </PopoverContent>
    </Popover>
  );
}
