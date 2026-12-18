import { useEffect, useState } from "react";
import { Coins, Save } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { toCents, centsInput, fieldCls } from "@/components/gestao/shared";

// Financeiro: every plan of the list with its cost, saved together (feeds "Lucro por plano").
export function PlanCostsEditor({ onSaved }) {
  const [plans, setPlans] = useState([]);
  const [vals, setVals] = useState({});
  const [saved, setSaved] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([api.get("/gestao/lists"), api.get("/gestao/plan-costs")]).then(([l, c]) => {
      setPlans(l.data.plans || []);
      setSaved(c.data);
      setVals(Object.fromEntries((l.data.plans || []).map((p) => [p, c.data[p] ? centsInput(c.data[p]) : ""])));
    }).catch(() => toast.error("Não foi possível carregar os planos"));
  }, []);
  const dirty = plans.some((p) => (vals[p] === "" ? 0 : toCents(vals[p])) !== (saved[p] || 0));
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.put("/gestao/plan-costs", { costs: Object.fromEntries(plans.map((p) => [p, vals[p] === "" ? 0 : toCents(vals[p])])) });
      setSaved(r.data);
      toast.success("Custos dos planos salvos");
      onSaved?.();
    } catch { toast.error("Não foi possível salvar os custos"); }
    finally { setBusy(false); }
  };
  if (!plans.length) return null;
  return (
    <section data-testid="gfin-plan-costs" className="rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4 mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <Coins className="h-4 w-4 text-amber-300" />
        <p className="font-semibold text-sm flex-1">Custo dos planos <span className="text-xs text-slate-500 font-normal">quanto cada plano custa para você</span></p>
        <button type="button" data-testid="gfin-plan-costs-save" disabled={!dirty || busy} onClick={save}
          className="h-8 inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 text-xs font-semibold text-emerald-950 hover:bg-emerald-400 disabled:opacity-40 transition-colors">
          <Save className="h-3.5 w-3.5" /> {busy ? "Salvando…" : "Salvar todos"}
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {plans.map((p, i) => (
          <label key={p} className="block rounded-lg border border-white/[0.06] bg-[#0A0D14] p-2">
            <span className="block text-[11px] text-slate-400 truncate" title={p}>{p}</span>
            <div className="flex items-center gap-1 mt-1"><span className="text-xs text-slate-500">R$</span>
              <Input data-testid={`gfin-plan-cost-${i}`} value={vals[p] ?? ""} onChange={(e) => setVals({ ...vals, [p]: e.target.value })} inputMode="decimal" placeholder="0,00" className={`${fieldCls} h-8`} />
            </div>
          </label>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Clientes sem custo próprio usam o custo do plano. Todo cliente novo com o plano já recebe esse custo.</p>
    </section>
  );
}
