import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2, RefreshCw, Copy } from "lucide-react";
import { api } from "@/lib/api";
import { DeleteCompanyButton } from "@/components/DeleteCompanyDialog";
import { ResellerToggle } from "@/components/ResellerToggle";
import { ResellerInvoices } from "@/components/ResellerInvoices";
import { ResellerReportButton } from "@/components/ResellerReport";
import { PlatformMpCard } from "@/components/PlatformMpCard";

const ST = { trial: ["Em teste", "bg-sky-500/15 text-sky-300"], expired: ["Teste terminou", "bg-amber-400/15 text-amber-300"], active: ["Ativa", "bg-emerald-500/15 text-emerald-300"], pending_payment: ["Aguardando pagamento", "bg-amber-400/15 text-amber-300"],
  suspended: ["Suspensa", "bg-rose-500/15 text-rose-300"], cancelled: ["Cancelada", "bg-white/[0.06] text-slate-400"] };
const d = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");

// Owner panel: companies that signed up for Pulse Zoom online and their Mercado Pago subscription.
export default function Companies() {
  const [items, setItems] = useState(null);
  const [phone, setPhone] = useState("");
  useEffect(() => { api.get("/releases/admin/settings").then((r) => setPhone(r.data.alert_phone || "")).catch(() => {}); }, []);
  const savePhone = () => api.put("/releases/admin/settings", { alert_phone: phone }).then(() => toast.success("Número de aviso salvo")).catch(() => toast.error("Não foi possível salvar"));
  const load = () => api.get("/admin/companies").then((r) => setItems(r.data)).catch(() => toast.error("Não foi possível carregar as empresas"));
  useEffect(() => { load(); }, []);
  const act = (c, action) => api.post(`/admin/companies/${c.id}/action`, { action }).then(load).catch((e) => toast.error(e.response?.data?.detail || "Falhou"));
  const sync = (c) => api.post(`/admin/companies/${c.id}/sync`).then(() => { toast.success("Atualizado com o Mercado Pago"); load(); }).catch((e) => toast.error(e.response?.data?.detail || "Falhou"));
  const link = `${window.location.origin}/assinar`;
  const count = (s) => (items || []).filter((c) => c.status === s).length;
  return (
    <div data-testid="companies-page" className="h-full overflow-y-auto"><div className="max-w-6xl mx-auto px-4 sm:px-8 py-8">
      <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight flex items-center gap-3"><Building2 className="h-8 w-8 text-emerald-400" /> Empresas assinantes</h1>
      <PlatformMpCard />
      <div className="mt-4"><ResellerInvoices /></div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-400">Link de venda:
        <code data-testid="companies-link" className="rounded bg-white/[0.05] px-2 py-1 text-emerald-300">{link}</code>
        <button type="button" data-testid="companies-link-copy" onClick={() => { navigator.clipboard.writeText(link); toast.success("Link copiado"); }} className="text-slate-400 hover:text-slate-200"><Copy className="h-4 w-4" /></button>
      </div>
      <div data-testid="companies-alert" className="mt-4 flex flex-wrap items-center gap-2 text-sm text-slate-400">
        Avisos no WhatsApp (nova assinatura, pagamento recusado, suspensão) para:
        <input data-testid="companies-alert-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 99999-9999"
          className="h-9 w-48 rounded-md bg-[#0B0E14] border border-white/[0.1] px-3 text-slate-100" />
        <button type="button" data-testid="companies-alert-save" onClick={savePhone} className="h-9 rounded-md bg-emerald-500 px-3 text-xs font-semibold text-emerald-950">Salvar</button>
        <span className="text-[11px] text-slate-500">(o mesmo número dos avisos de servidor sem contato)</span>
      </div>
      <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[["trial", "Em teste"], ["active", "Ativas"], ["pending_payment", "Aguardando"], ["suspended", "Suspensas"]].map(([k, l]) => (
          <div key={k} data-testid={`companies-count-${k}`} className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4"><p className="text-[11px] uppercase tracking-wider text-slate-400">{l}</p><p className="text-2xl font-extrabold mt-1">{count(k)}</p></div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">Receita mensal prevista: <span className="text-emerald-300 font-semibold">R$ {(count("active") * 50).toLocaleString("pt-BR")},00</span> ({count("active")} ativas × R$ 50)</p>
      <div className="mt-6 rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {items?.length === 0 && <p className="p-6 text-sm text-slate-500">Nenhuma empresa se cadastrou ainda. Divulgue o link de venda.</p>}
        {(items || []).map((c) => { const [l, cls] = ST[c.status] || [c.status, "bg-white/[0.06]"]; return (
          <div key={c.id} data-testid={`company-row-${c.id}`} className="p-4 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[220px]">
              <p className="font-semibold">{c.company} <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>{l}</span></p>
              <p className="text-xs text-slate-400 mt-0.5">{c.owner_name} · {c.email} · {c.phone}{c.city ? ` · ${c.city}` : ""}</p>
              {(c.referral_credits > 0 || c.referred_by_name) && (
                <p data-testid={`company-referral-${c.id}`} className="text-[11px] text-fuchsia-300 mt-0.5">
                  {c.referred_by_name ? `Indicada por ${c.referred_by_name}` : ""}{c.referred_by_name && c.referral_credits > 0 ? " · " : ""}
                  {c.referral_credits > 0 ? `${c.referral_credits} mês(es) grátis a dar por indicação` : ""}
                </p>
              )}
              {c.reseller_name && <p data-testid={`company-soldby-${c.id}`} className="text-[11px] text-sky-300 mt-0.5">Vendida pela revenda {c.reseller_name}{c.price_cents ? ` · R$ ${(c.price_cents / 100).toFixed(2).replace(".", ",")}/mês` : ""}</p>}
              <p className="text-[11px] text-slate-500 mt-0.5">Cadastro {d(c.created_at)} · {c.paid_until ? `paga até ${d(c.paid_until)}` : `teste até ${d(c.trial_ends_at)}`} · último pagamento {d(c.last_payment_at)}{c.last_payment_status ? ` (${c.last_payment_status})` : ""}</p>
            </div>
            {c.referral_credits > 0 && (
              <button type="button" data-testid={`company-referral-given-${c.id}`} onClick={() => act(c, "referral_given")}
                className="h-8 rounded-md border border-fuchsia-400/40 px-3 text-xs text-fuchsia-300">Mês grátis dado</button>
            )}
            {!c.reseller_name && <ResellerToggle c={c} onDone={load} />}
            {c.is_reseller && <ResellerReportButton c={c} />}
            {c.status !== "cancelled" && <button type="button" data-testid={`company-pay-month-${c.id}`} title="Baixa manual: encerra o teste e paga 30 dias"
              onClick={() => { if (window.confirm(`Dar baixa manual na mensalidade de ${c.company}? ${c.status === "trial" ? "O teste termina hoje e " : ""}a assinatura fica paga por mais 30 dias.`))
                api.post(`/admin/companies/${c.id}/pay-month`).then((r) => { toast.success(`Baixa feita: paga até ${d(r.data.paid_until)}`); load(); })
                  .catch((e) => toast.error(e.response?.data?.detail || "Não foi possível dar baixa")); }}
              className="h-8 rounded-md border border-emerald-500/40 px-3 text-xs text-emerald-300 hover:bg-emerald-500/10 transition-colors">Dar baixa mensalidade</button>}
            {c.is_reseller && <button type="button" data-testid={`company-reseller-pay-${c.id}`} title="Baixa manual da taxa da revenda (empresas vendidas por ela)"
              onClick={() => { if (window.confirm(`Dar baixa na taxa de revenda de ${c.company} deste mês? Se estiver suspensa, ela e as empresas dela voltam a funcionar.`))
                api.post(`/admin/companies/${c.id}/reseller-pay-month`).then(() => { toast.success("Baixa feita na taxa da revenda"); load(); window.dispatchEvent(new Event("reseller-invoices")); })
                  .catch((e) => toast.error(e.response?.data?.detail || "Não foi possível dar baixa")); }}
              className="h-8 rounded-md border border-sky-500/40 px-3 text-xs text-sky-300 hover:bg-sky-500/10 transition-colors">Baixa taxa revenda</button>}
            {c.can_undo_manual && <button type="button" data-testid={`company-unpay-month-${c.id}`} title="Desfazer a última baixa manual"
              onClick={() => { if (window.confirm(`Desfazer a última baixa manual de ${c.company}?`))
                api.post(`/admin/companies/${c.id}/unpay-month`).then(() => { toast.success("Baixa desfeita"); load(); })
                  .catch((e) => toast.error(e.response?.data?.detail || "Não foi possível desfazer")); }}
              className="h-8 rounded-md border border-white/[0.12] px-3 text-xs text-slate-300">Desfazer baixa</button>}
            <button type="button" data-testid={`company-sublink-${c.id}`} title="Copiar o link da assinatura para enviar ao cliente"
              onClick={() => { navigator.clipboard.writeText(`${window.location.origin}/assinatura?empresa=${c.id}`); toast.success("Link da assinatura copiado"); }}
              className="h-8 w-8 grid place-items-center rounded-md border border-white/[0.1] text-slate-400 hover:text-slate-200"><Copy className="h-3.5 w-3.5" /></button>
            <button type="button" data-testid={`company-sync-${c.id}`} onClick={() => sync(c)} title="Atualizar com o Mercado Pago" className="h-8 w-8 grid place-items-center rounded-md border border-white/[0.1] text-slate-400 hover:text-slate-200"><RefreshCw className="h-3.5 w-3.5" /></button>
            {c.status === "suspended" ? <button type="button" data-testid={`company-reactivate-${c.id}`} onClick={() => act(c, "reactivate")} className="h-8 rounded-md border border-emerald-500/40 px-3 text-xs text-emerald-300">Reativar</button>
              : c.status !== "cancelled" && <button type="button" data-testid={`company-suspend-${c.id}`} onClick={() => act(c, "suspend")} className="h-8 rounded-md border border-amber-400/40 px-3 text-xs text-amber-300">Suspender</button>}
            {c.status !== "cancelled" && <button type="button" data-testid={`company-cancel-${c.id}`} onClick={() => window.confirm(`Cancelar a assinatura de ${c.company} no Mercado Pago? Não dá para desfazer.`) && act(c, "cancel")} className="h-8 rounded-md border border-rose-500/40 px-3 text-xs text-rose-300">Cancelar assinatura</button>}
            <DeleteCompanyButton company={c} onDone={load} />
          </div>
        ); })}
      </div>
    </div></div>
  );
}
