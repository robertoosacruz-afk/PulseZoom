import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fieldCls, toCents, centsInput } from "@/components/gestao/shared";

const SCREENS = ["1", "2", "3", "4", "5"];

// Price of the chosen plan by number of screens: picking plan/telas fills "Valor" by itself.
export function priceFor(prices, plan, screens) {
  const v = (prices[plan] || {})[String(Number(screens) || 1)];
  return v ? centsInput(v) : null;
}

export function PlanPrices({ plan, prices, setPrices }) {
  const [v, setV] = useState({});
  useEffect(() => setV(Object.fromEntries(SCREENS.map((s) => [s, prices[plan]?.[s] ? centsInput(prices[plan][s]) : ""]))), [plan, prices]);
  if (!plan) return null;
  const save = () => api.put("/gestao/plan-prices", { prices: { [plan]: Object.fromEntries(SCREENS.map((s) => [s, v[s] ? toCents(v[s]) : 0])) } })
    .then((r) => { setPrices(r.data); toast.success(`Preços do plano ${plan} salvos`); }).catch(() => toast.error("Não foi possível salvar os preços"));
  return (
    <div data-testid="gclient-plan-prices" className="col-span-6 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
      <p className="text-xs text-slate-300">Preço do plano "{plan}" por telas (R$)</p>
      <div className="mt-2 grid grid-cols-3 sm:grid-cols-5 gap-2">
        {SCREENS.map((s) => (
          <div key={s}>
            <span className="text-[10px] text-slate-500">{s} tela{s === "1" ? "" : "s"}</span>
            <Input data-testid={`gclient-plan-price-${s}`} value={v[s] ?? ""} onChange={(e) => setV({ ...v, [s]: e.target.value })} inputMode="decimal" placeholder="0,00" className={fieldCls} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" data-testid="gclient-plan-prices-save" onClick={save} className="h-8 rounded-md border border-emerald-500/40 px-3 text-xs text-emerald-300 hover:bg-emerald-500/10">Salvar preços do plano</button>
        <span className="text-[11px] text-slate-500">Ao escolher o plano e as telas, o Valor entra sozinho.</span>
      </div>
    </div>
  );
}
