import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, TrendingUp } from "lucide-react";
import { api } from "@/lib/api";
import { brl } from "@/components/gestao/shared";
import { PlanCostsEditor } from "@/components/gestao/PlanCostsEditor";

const shift = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const label = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

// Financeiro: what each plan brought in the month, minus its cost.
export function PlanProfit() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [d, setD] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { api.get("/gestao/plan-profit", { params: { month } }).then((r) => setD(r.data)).catch(() => setD(null)); }, [month, tick]);
  return (
    <>
    <PlanCostsEditor onSaved={() => setTick((t) => t + 1)} />
    <section data-testid="gfin-plan-profit" className="rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <TrendingUp className="h-4 w-4 text-emerald-400" />
        <p className="font-semibold text-sm flex-1">Lucro por plano</p>
        <button data-testid="gfin-plan-profit-prev" onClick={() => setMonth(shift(month, -1))} className="p-1 rounded hover:bg-white/[0.06] text-slate-400"><ChevronLeft className="h-4 w-4" /></button>
        <span data-testid="gfin-plan-profit-month" className="text-xs text-slate-300 capitalize w-32 text-center">{label(month)}</span>
        <button data-testid="gfin-plan-profit-next" onClick={() => setMonth(shift(month, 1))} className="p-1 rounded hover:bg-white/[0.06] text-slate-400"><ChevronRight className="h-4 w-4" /></button>
      </div>
      {!d ? <p className="mt-3 text-xs text-slate-500">Carregando…</p> : d.plans.length === 0 ? (
        <p data-testid="gfin-plan-profit-empty" className="mt-3 text-xs text-slate-500">Nenhum plano com clientes ou recebimentos neste mês.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500">
              <tr className="text-left">
                <th className="py-1.5 font-medium">Plano</th><th className="font-medium text-right">Clientes</th><th className="font-medium text-right">Valor dos planos</th>
                <th className="font-medium text-right">Recebido</th><th className="font-medium text-right">Custo</th><th className="font-medium text-right">Lucro</th><th className="font-medium text-right">Margem</th><th className="font-medium text-right">Lucro previsto</th>
              </tr>
            </thead>
            <tbody>
              {d.plans.map((p) => (
                <tr key={p.plan} data-testid={`gfin-plan-row-${p.plan}`} className="border-t border-white/[0.05]">
                  <td className="py-2 text-slate-200">{p.plan}{!p.has_cost && p.plan !== "Sem plano" && <span data-testid={`gfin-plan-nocost-${p.plan}`} className="ml-1.5 text-[10px] text-amber-300">sem custo cadastrado</span>}</td>
                  <td className="text-right text-slate-400">{p.active_clients}</td>
                  <td className="text-right text-slate-400">{brl(p.expected_cents)}</td>
                  <td className="text-right text-slate-200">{brl(p.received_cents)}<span className="text-slate-500"> ({p.paid_count})</span></td>
                  <td className="text-right text-rose-300">{brl(p.cost_cents)}</td>
                  <td className={`text-right font-semibold ${p.profit_cents >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{brl(p.profit_cents)}</td>
                  <td className="text-right text-slate-400">{pct(p.profit_cents, p.received_cents)}</td>
                  <td data-testid={`gfin-plan-expected-${p.plan}`} className={`text-right ${p.expected_profit_cents >= 0 ? "text-emerald-200/80" : "text-rose-300"}`}>{brl(p.expected_profit_cents)}</td>
                </tr>
              ))}
              <tr data-testid="gfin-plan-total" className="border-t border-white/[0.12] font-semibold">
                <td className="py-2">Total</td><td className="text-right">{d.total.active_clients}</td><td className="text-right">{brl(d.total.expected_cents)}</td>
                <td className="text-right">{brl(d.total.received_cents)}</td><td className="text-right text-rose-300">{brl(d.total.cost_cents)}</td>
                <td className={`text-right ${d.total.profit_cents >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{brl(d.total.profit_cents)}</td>
                <td className="text-right text-slate-400">{pct(d.total.profit_cents, d.total.received_cents)}</td>
                <td data-testid="gfin-plan-expected-total" className="text-right text-emerald-200/80">{brl(d.total.expected_profit_cents)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-slate-500">Recebido: mensalidades pagas no mês. Custo: o custo total do cliente ou, se vazio, o custo salvo no plano. Lucro previsto: soma do valor dos planos ativos menos o custo (uma cobrança de cada cliente).</p>
        </div>
      )}
    </section>
    </>
  );
}
