import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { api } from "@/lib/api";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ClientHistory } from "@/components/gestao/ClientHistory";
import { ClientPanelBox } from "@/components/gestao/ClientPanelBox";
import { UndoPayButton } from "@/components/gestao/UndoPayButton";
import { ProofButton } from "@/components/gestao/ProofButton";
import { ReferralBadge } from "@/components/gestao/ReferralBadge";
import { Author, brl, fmtDate, payLabel } from "@/components/gestao/shared";

const Row = ({ k, v }) => (v ? <p className="text-sm"><span className="text-slate-500">{k}: </span>{v}</p> : null);
const CopyRow = ({ k, v, id }) => (v ? (
  <p className="text-sm flex items-center gap-1.5"><span className="text-slate-500">{k}: </span><span data-testid={`gclient-${id}-value`} className="font-mono break-all">{v}</span>
    <button type="button" data-testid={`gclient-copy-${id}`} title={`Copiar ${k}`} onClick={() => navigator.clipboard.writeText(v).then(() => toast.success(`${k} copiado`)).catch(() => toast.error("Não foi possível copiar"))}
      className="shrink-0 h-7 w-7 grid place-items-center rounded-md border border-white/[0.1] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40 transition-colors"><Copy className="h-3.5 w-3.5" /></button></p>
) : null);

export function ClientDetail({ clientId, onOpenChange }) {
  const [c, setC] = useState(null);
  const reload = () => api.get(`/gestao/clients/${clientId}`).then((r) => setC(r.data)).catch(() => {});
  useEffect(() => {
    let live = true; // ignore answers for a client that is no longer open
    setC(null);
    if (clientId) api.get(`/gestao/clients/${clientId}`).then((r) => live && setC(r.data)).catch(() => live && setC({ missing: true }));
    return () => { live = false; };
  }, [clientId]);
  const a = c?.address || {};
  const p = c?.plan || {}, inf = c?.info || {};
  const addr = [a.street && `${a.street}${a.number ? `, ${a.number}` : ""}`, a.district, a.city && `${a.city}${a.state ? `/${a.state}` : ""}`, a.zip].filter(Boolean).join(" · ");
  return (
    <Sheet open={!!clientId} onOpenChange={onOpenChange}>
      <SheetContent data-testid="gclient-detail" className="bg-[#0E121B] border-white/[0.08] text-slate-100 w-full sm:max-w-md overflow-y-auto">
        <SheetHeader><SheetTitle className="text-slate-100">{c?.missing ? "Cliente não encontrado" : c?.name || "Carregando…"}</SheetTitle></SheetHeader>
        {c && !c.missing && (
          <div className="mt-4 space-y-5">
            <Author d={c} testId="gclient-detail-author" className="whitespace-normal" />
            <ReferralBadge clientId={c.id} testId="gclient-referrals" />
            <div className="space-y-1">
              <Row k="Telefone" v={c.phone} /><Row k="Telefone 2" v={c.phone2} /><Row k="CPF/CNPJ" v={c.document} /><Row k="E-mail" v={c.email} />
              <Row k="Nascimento" v={fmtDate(c.birth_date)} /><Row k="Endereço" v={addr} /><Row k="Obs." v={c.notes} />
            </div>
            {(p.plan || p.server || p.value_cents) && (
              <div data-testid="gclient-plan" className="rounded-xl border border-white/[0.07] p-3 space-y-1">
                <p className="text-sm font-semibold mb-1">Plano</p>
                <Row k="Servidor" v={p.server} /><Row k="Plano" v={p.plan} /><Row k="Valor" v={p.value_cents != null && brl(p.value_cents)} />
                <Row k="Pagamento" v={p.payment_method} /><Row k="Vencimento" v={fmtDate(p.due_date)} /><Row k="Dias do plano" v={p.period_days && `${p.period_days} dias`} /><Row k="Telas" v={p.screens} />
                {!p.screens && <p data-testid="gclient-screens-warn" className="text-[11px] text-amber-300 rounded-md border border-amber-400/30 bg-amber-400/[0.06] px-2 py-1">Campo "Telas" vazio: edite o cliente e informe as telas para o desconto de indicação sair certo.</p>}
                <Row k="Custo total" v={p.total_cost_cents != null && brl(p.total_cost_cents)} /><Row k="Créditos" v={p.credits} />
                <p data-testid="gclient-billing-status" className={`text-[11px] ${p.billing ? "text-emerald-300" : "text-slate-500"}`}>
                  {p.billing ? (c.plan_charge ? `Cobrança em aberto: ${brl(c.plan_charge.amount_cents)} vence ${fmtDate(c.plan_charge.due_date)}` : "Cobrança mensal ligada") : "Sem cobrança automática"}
                </p>
              </div>
            )}
            <ClientPanelBox key={c.id} client={c} onChanged={reload} />
            {Object.values(inf).some(Boolean) && (
              <div data-testid="gclient-info" className="rounded-xl border border-white/[0.07] p-3 space-y-1">
                <p className="text-sm font-semibold mb-1">Info</p>
                <Row k="Captação" v={inf.source} /><Row k="Indicado por" v={inf.referred_by} /><Row k="Dispositivo" v={inf.device} />
                <Row k="Aplicativo" v={inf.app} /><Row k="Venc. aplicativo" v={fmtDate(inf.app_due)} /><CopyRow k="Mac" v={inf.mac} id="mac" />
                <CopyRow k="Device key" v={inf.device_key} id="device-key" />
                <Row k="Tipo de cliente" v={inf.client_type} /><Row k="Ponto celular" v={inf.has_cell_point == null ? "" : inf.has_cell_point ? "Sim" : "Não"} />
                <Row k="Cliente desde" v={inf.signup_date ? inf.signup_date.split("-").reverse().join("/") : ""} />
                <Row k="Mensagens" v={inf.no_messages ? "Não recebe" : inf.no_messages_until ? `Pausadas até ${inf.no_messages_until.split("-").reverse().join("/")}${inf.no_messages_until_time ? ` às ${inf.no_messages_until_time}` : ""}` : ""} />
              </div>
            )}
            <div className="rounded-xl border border-amber-400/30 bg-amber-400/[0.06] p-3">
              <p className="text-xs text-slate-400">Falta pagar</p>
              <p data-testid="gclient-owed" className="text-xl font-bold text-amber-300 tabular-nums">{brl(c.owed_cents)}</p>
            </div>
            {c.paid_recent?.length > 0 && (
              <div data-testid="gclient-paid-recent">
                <p className="text-sm font-semibold mb-2">Últimas baixas</p>
                <div className="space-y-2">
                  {c.paid_recent.map((r) => (
                    <div key={r.id} data-testid={`gclient-paid-${r.id}`} className="rounded-lg border border-white/[0.06] p-3 text-sm flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p>{r.of ? `Parcela ${r.number}/${r.of}` : `Mensalidade ${r.number || ""}`} · <span className="font-semibold tabular-nums">{brl(r.amount_cents)}</span></p>
                        <p className="text-[11px] text-slate-500">vence {fmtDate(r.due_date)} · paga {fmtDate(r.paid_date)}{r.paid_by_name ? ` por ${r.paid_by_name}` : ""}</p>
                      </div>
                      <div className="flex flex-col gap-1 items-end"><ProofButton rec={r} onDone={reload} /><UndoPayButton rec={{ ...r, client_name: c.name }} onDone={reload} /></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div>
              <p className="text-sm font-semibold mb-2">Compras ({c.sales.length})</p>
              <div className="space-y-2">
                {c.sales.map((s) => (
                  <div key={s.id} data-testid={`gclient-sale-${s.id}`} className={`rounded-lg border border-white/[0.06] p-3 text-sm ${s.status === "cancelled" ? "opacity-50" : ""}`}>
                    <div className="flex justify-between gap-2"><span>{fmtDate(s.sale_date)}</span><span className="font-semibold tabular-nums">{brl(s.total_cents)}</span></div>
                    <p className="text-xs text-slate-400 mt-0.5 truncate">{s.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{payLabel(s)}{s.payment === "prazo" ? ` em ${s.installments}x` : s.payment === "assinatura" ? " mensal" : ""}{s.status === "cancelled" ? " · cancelada" : ""}</p>
                    <Author d={s} made="Vendido" testId={`gclient-sale-author-${s.id}`} className="mt-0.5" />
                  </div>
                ))}
                {c.sales.length === 0 && <p className="text-xs text-slate-500">Nenhuma compra ainda.</p>}
              </div>
            </div>
            <ClientHistory items={c.history} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
