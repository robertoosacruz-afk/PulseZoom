import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";

const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Owner: monthly invoices of the resellers (paid or open).
export function ResellerInvoices() {
  const [list, setList] = useState([]);
  const load = () => api.get("/admin/companies/reseller-invoices").then((r) => setList(r.data)).catch(() => {});
  useEffect(() => { load(); window.addEventListener("reseller-invoices", load); return () => window.removeEventListener("reseller-invoices", load); }, []);
  const pay = async (i) => {
    if (!window.confirm(`Dar baixa manual na mensalidade de ${i.reseller} (${brl(i.amount_cents)})? Se estiver suspensa, ela e as empresas dela voltam a funcionar.`)) return;
    try { await api.post(`/admin/companies/reseller-invoices/${i.id}/pay`); toast.success("Baixa feita, revenda liberada"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível dar baixa"); }
  };
  const unpay = async (i) => {
    if (!window.confirm(`Desfazer a baixa manual de ${i.reseller} (${brl(i.amount_cents)})? A mensalidade volta a ficar em aberto e, se já tiver passado do prazo, a revenda será suspensa de novo.`)) return;
    try { await api.post(`/admin/companies/reseller-invoices/${i.id}/unpay`); toast.success("Baixa desfeita, mensalidade em aberto"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível desfazer"); }
  };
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
            <span data-testid={`reseller-invoice-status-${i.id}`} className={i.status === "paid" ? "text-emerald-300" : "text-amber-300"}>{i.status === "paid" ? (i.paid_manually ? "Paga (baixa manual)" : "Paga") : i.error ? "Erro no Mercado Pago" : "Em aberto"}</span>
            {i.paid_manually && <button data-testid={`reseller-invoice-unpay-${i.id}`} onClick={() => unpay(i)} className="px-2.5 py-1 rounded-full border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 transition-colors">Desfazer baixa</button>}
            {i.status === "open" && <button data-testid={`reseller-invoice-pay-${i.id}`} onClick={() => pay(i)} className="px-2.5 py-1 rounded-full border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 transition-colors">Dar baixa</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
