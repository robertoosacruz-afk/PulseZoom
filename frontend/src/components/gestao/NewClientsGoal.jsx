import { useEffect, useState } from "react";
import { Target, Pencil, Check } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

// Gestão dashboard: monthly goal of new clients with a progress bar (editable).
export function NewClientsGoal({ count = 0, goal: initial = 0 }) {
  const [goal, setGoal] = useState(initial);
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(String(initial || ""));
  useEffect(() => { setGoal(initial); }, [initial]);
  const save = async () => {
    try {
      const r = await api.put("/gestao/new-clients-goal", { goal: Number(v) || 0 });
      setGoal(r.data.goal); setEdit(false); toast.success("Meta salva");
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
  };
  const pct = goal ? Math.min(100, Math.round((count / goal) * 100)) : 0;
  const done = goal > 0 && count >= goal;
  return (
    <div data-testid="new-clients-goal" className="mt-5 rounded-2xl border border-white/[0.07] bg-[#111622]/90 p-4 sm:p-5">
      <div className="flex items-center gap-3 flex-wrap">
        <Target className={`h-5 w-5 ${done ? "text-amber-300" : "text-emerald-400"}`} />
        <p className="text-sm font-semibold flex-1">Meta de clientes novos no mês</p>
        {edit ? (
          <span className="flex items-center gap-2">
            <input data-testid="new-clients-goal-input" autoFocus inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && save()} placeholder="ex.: 20" className="h-8 w-20 rounded-md bg-[#0B0E14] border border-white/[0.1] px-2 text-sm" />
            <button type="button" data-testid="new-clients-goal-save" onClick={save} className="h-8 w-8 grid place-items-center rounded-md bg-emerald-500 text-emerald-950"><Check className="h-4 w-4" /></button>
          </span>
        ) : (
          <button type="button" data-testid="new-clients-goal-edit" onClick={() => { setV(String(goal || "")); setEdit(true); }} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-emerald-300">
            <Pencil className="h-3.5 w-3.5" /> {goal ? "Alterar meta" : "Definir meta"}
          </button>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-2xl font-extrabold tabular-nums"><span data-testid="new-clients-goal-count">{count}</span>{goal > 0 && <span className="text-base text-slate-500"> / <span data-testid="new-clients-goal-value">{goal}</span></span>}</p>
        <p data-testid="new-clients-goal-status" className={`text-xs ${done ? "text-amber-300 font-semibold" : "text-slate-400"}`}>
          {!goal ? "Defina uma meta para acompanhar" : done ? "Meta batida! 🎉" : `faltam ${goal - count} · ${pct}%`}
        </p>
      </div>
      <div className="h-2.5 mt-2 rounded-full bg-white/[0.06] overflow-hidden">
        <div data-testid="new-clients-goal-bar" className={`h-full rounded-full transition-[width] duration-700 ${done ? "bg-amber-400" : "bg-gradient-to-r from-emerald-500 to-emerald-300"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
