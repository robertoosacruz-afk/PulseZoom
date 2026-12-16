import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Owner: monthly invoices of the resellers (paid or open).
export function ResellerInvoices() {
  const [list, setList] = useState([]);
  useEffect(() => { api.get("/admin/companies/reseller-invoices").then((r) => setList(r.data)).catch(() => {}); }, []);
  if (!list.length) return null;
  return (
    <div data-testid="owner-reseller-invoices" className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4 mb-4">
      <p className="text-sm font-semibold">Mensalidades das revendas</p>
      <div className="mt-2 divide-y divide-white/[0.06]">
        {list.map((i) => (
          <div key={`${i.rid}-${i.month}`} className="py-2 flex flex-wrap items-center gap-3 text-xs">
            <span className="w-16 text-slate-300">{i.month.slice(5, 7)}/{i.month.slice(0, 4)}</span>
            <span className="flex-1 text-slate-300">{i.reseller} · {i.active} ativa(s)</span>
            <b>{brl(i.amount_cents)}</b>
            <span className={i.status === "paid" ? "text-emerald-300" : "text-amber-300"}>{i.status === "paid" ? "Paga" : i.error ? "Erro no Mercado Pago" : "Em aberto"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
