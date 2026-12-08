import { brl, fmtDate } from "@/components/gestao/shared";

const pct = (s) => (s.total_cents > 0 ? `${((s.profit_cents / s.total_cents) * 100).toFixed(1).replace(".", ",")}%` : "—");

export const ProfitBySale = ({ sales }) => (
  <div data-testid="gexp-profit-sales" className="mt-6">
    <h2 className="mb-2 text-sm font-semibold text-slate-300">Lucro por venda</h2>
    {sales.length === 0 ? <p data-testid="gexp-profit-empty" className="text-xs text-slate-500">Nenhuma venda neste mês.</p> : (
      <div className="rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {sales.map((s) => (
          <div key={s.id} data-testid={`gexp-profit-row-${s.id}`} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{s.client_name}</p>
              <p className="text-[11px] text-slate-500 truncate">{fmtDate(s.sale_date)} · {s.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
            </div>
            <div className="text-right text-xs tabular-nums">
              <p className="text-slate-300">{brl(s.total_cents)} <span className="text-amber-300/90">− {brl(s.cost_cents)}</span></p>
              <p data-testid={`gexp-profit-value-${s.id}`} className={`font-semibold text-sm ${s.profit_cents >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{brl(s.profit_cents)} · {pct(s)}</p>
              {s.cost_missing && <p data-testid={`gexp-profit-missing-${s.id}`} className="text-[10px] text-amber-300/80">sem custo cadastrado</p>}
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
);
