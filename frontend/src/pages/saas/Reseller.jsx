import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Store, Copy, KeyRound, Users, Wallet } from "lucide-react";
import { api } from "@/lib/api";
import { ResellerReport } from "@/components/ResellerReport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const d = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");
const ST = { trial: "Em teste", expired: "Teste terminou", active: "Ativa", pending_payment: "Aguardando pagamento", suspended: "Suspensa", cancelled: "Cancelada" };
const card = "rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4";
const fld = "mt-1 h-10 bg-[#0B0E14] border-white/[0.1]";
const copy = (t) => navigator.clipboard.writeText(t).then(() => toast.success("Copiado"));

function SalesSettings({ s, onSaved }) {
  const [f, setF] = useState({ price: (s.price_cents / 100).toFixed(2).replace(".", ","), trial_days: s.trial_days, brand: s.brand, support_phone: s.support_phone, alert_phone: s.alert_phone || "" });
  const save = async () => {
    try {
      await api.put("/reseller/settings", { price_cents: Math.round(Number(String(f.price).replace(/\./g, "").replace(",", ".")) * 100), trial_days: Number(f.trial_days) || 0, brand: f.brand, support_phone: f.support_phone, alert_phone: f.alert_phone });
      toast.success("Valores salvos"); onSaved();
    } catch (e) { toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Confira: mensalidade a partir de R$ 5,00 e teste de 0 a 60 dias"); }
  };
  const inp = (k, label, props = {}) => <div><Label className="text-xs text-slate-400">{label}</Label><Input data-testid={`reseller-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={fld} {...props} /></div>;
  return (
    <div className={card}>
      <p className="font-semibold flex items-center gap-2"><Wallet className="h-4 w-4 text-emerald-400" /> Seus valores de venda</p>
      <div className="mt-3 grid sm:grid-cols-2 gap-3">
        {inp("price", "Mensalidade que seus clientes pagam (R$)", { inputMode: "decimal" })}
        {inp("trial_days", "Dias de teste grátis", { type: "number", min: 0, max: 60 })}
        {inp("brand", "Nome que aparece para o cliente", { placeholder: "Ex.: Zap Atendimento" })}
        {inp("support_phone", "WhatsApp de suporte (com DDD)", { inputMode: "tel" })}
        {inp("alert_phone", "WhatsApp para seus avisos (cadastro, pagamento, atraso)", { inputMode: "tel", placeholder: "vazio = telefone da sua empresa" })}
      </div>
      <Button data-testid="reseller-save-settings" size="sm" onClick={save} className="mt-3 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Salvar valores</Button>
    </div>
  );
}

function MercadoPago({ mp, webhook, onSaved }) {
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const save = async () => {
    try { const r = await api.put("/reseller/mercadopago", { token, webhook_secret: secret }); toast.success(`Mercado Pago conectado${r.data.account ? `: ${r.data.account}` : ""}`); setToken(""); setSecret(""); onSaved(); }
    catch (e) { toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Cole o Access Token completo"); }
  };
  return (
    <div className={card}>
      <p className="font-semibold flex items-center gap-2"><KeyRound className="h-4 w-4 text-sky-400" /> Seu Mercado Pago (onde você recebe)</p>
      <p data-testid="reseller-mp-status" className={`mt-1 text-xs ${mp.configured ? "text-emerald-300" : "text-amber-300"}`}>
        {mp.configured ? `Conectado (token ${mp.token_hint})${mp.has_secret ? " · avisos de pagamento ativos" : " · falta a assinatura secreta dos avisos"}` : "Ainda não conectado: seu link de cadastro só funciona depois disso."}</p>
      <ol className="mt-2 text-[11px] text-slate-400 list-decimal pl-4 space-y-0.5">
        <li>No Mercado Pago: Seu negócio → Configurações → Gestão e administração → <b>Credenciais de produção</b>. Copie o <b>Access Token</b>.</li>
        <li>Em <b>Webhooks</b> (Suas integrações), cole este endereço e marque “Planos e assinaturas” e “Pagamentos”:
          <button type="button" data-testid="reseller-copy-webhook" onClick={() => copy(webhook)} className="ml-1 inline-flex items-center gap-1 rounded border border-white/[0.1] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 break-all"><Copy className="h-3 w-3 shrink-0" />{webhook}</button></li>
        <li>Copie a <b>assinatura secreta</b> que o Mercado Pago mostra nos Webhooks.</li>
      </ol>
      <div className="mt-3 grid sm:grid-cols-2 gap-3">
        <div><Label className="text-xs text-slate-400">Access Token de produção</Label><Input data-testid="reseller-mp-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="APP_USR-..." className={fld} /></div>
        <div><Label className="text-xs text-slate-400">Assinatura secreta dos Webhooks</Label><Input data-testid="reseller-mp-secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={mp.has_secret ? "já salva (deixe vazio para manter)" : ""} className={fld} /></div>
      </div>
      <Button data-testid="reseller-save-mp" size="sm" disabled={token.length < 20} onClick={save} className="mt-3 bg-sky-500 hover:bg-sky-400 text-sky-950">Salvar Mercado Pago</Button>
    </div>
  );
}

const INV = { open: ["Em aberto", "text-amber-300"], paid: ["Paga", "text-emerald-300"] };
function Invoices({ list, fee }) {
  if (!fee) return null;
  return (
    <div data-testid="reseller-invoices" className={card}>
      <p className="font-semibold flex items-center gap-2"><Wallet className="h-4 w-4 text-amber-300" /> Sua mensalidade de revenda</p>
      <p className="text-[11px] text-slate-400 mt-0.5">Todo dia 1º sai a cobrança no Mercado Pago: empresas ativas × {brl(fee)}. O link também chega no seu WhatsApp. Com 15 dias sem pagar, sua revenda e as empresas dos seus clientes são suspensas e voltam sozinhas quando o pagamento entra.</p>
      {!list.filter((i) => i.status !== "free").length && <p className="mt-2 text-xs text-slate-500">Nenhuma cobrança ainda.</p>}
      <div className="mt-2 divide-y divide-white/[0.06]">
        {list.filter((i) => i.status !== "free").map((i) => (
          <div key={i.month} data-testid={`reseller-invoice-${i.month}`} className="py-2 flex items-center gap-3 text-sm">
            <span className="w-20 text-slate-300">{i.month.slice(5, 7)}/{i.month.slice(0, 4)}</span>
            <span className="flex-1 text-xs text-slate-400">{i.active} ativa(s) · <b className="text-slate-200">{brl(i.amount_cents)}</b></span>
            <span className={`text-xs ${INV[i.status]?.[1] || "text-slate-400"}`}>{INV[i.status]?.[0] || i.status}{i.paid_at ? ` em ${d(i.paid_at)}` : ""}</span>
            {i.status === "open" && i.init_point && <a data-testid={`reseller-invoice-pay-${i.month}`} href={i.init_point} target="_blank" rel="noreferrer" className="h-8 rounded-md bg-amber-400 px-3 text-xs font-semibold text-amber-950 grid place-items-center">Pagar</a>}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Reseller() {
  const [data, setData] = useState(null);
  const load = () => api.get("/reseller").then((r) => setData(r.data)).catch((e) => toast.error(e.response?.data?.detail || "Não foi possível carregar"));
  useEffect(() => { load(); }, []);
  const act = (c, action) => api.post(`/reseller/clients/${c.id}/action`, { action }).then(() => { toast.success(action === "suspend" ? "Empresa suspensa" : "Empresa reativada"); load(); }).catch((e) => toast.error(e.response?.data?.detail || "Falhou"));
  if (!data) return <div className="p-6 text-sm text-slate-400">Carregando…</div>;
  return (
    <div data-testid="reseller-page" className="h-full overflow-y-auto p-4 sm:p-8 space-y-4 max-w-5xl">
      <div><h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2"><Store className="h-7 w-7 text-emerald-400" /> Minha revenda</h1>
        <p className="text-sm text-slate-400 mt-1">Venda o sistema com o seu link, seus valores e receba no seu Mercado Pago.</p></div>
      <div className={card}>
        <p className="text-xs text-slate-400">Seu link de cadastro</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <code data-testid="reseller-link" className="flex-1 min-w-0 break-all rounded-lg bg-[#0B0E14] px-3 py-2 text-xs text-emerald-200">{data.link}</code>
          <Button data-testid="reseller-copy-link" size="sm" variant="outline" onClick={() => copy(data.link)} className="border-white/[0.1] bg-transparent"><Copy className="h-3.5 w-3.5 mr-1" /> Copiar</Button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3 text-center">
          <div><p className="text-xl font-bold">{data.clients.length}</p><p className="text-[11px] text-slate-400">cadastros</p></div>
          <div><p data-testid="reseller-active" className="text-xl font-bold text-emerald-300">{data.active}</p><p className="text-[11px] text-slate-400">ativas</p></div>
          <div><p data-testid="reseller-owed" className="text-xl font-bold text-amber-300">{brl(data.owed_cents)}</p><p className="text-[11px] text-slate-400">a pagar à plataforma este mês ({brl(data.fee_cents)} por ativa)</p></div>
        </div>
      </div>
      <div className={card}><p className="font-semibold mb-2">Relatório da sua revenda</p><ResellerReport url="/reseller/report" /></div>
      <Invoices list={data.invoices || []} fee={data.fee_cents} />
      <SalesSettings s={data.settings} onSaved={load} />
      <MercadoPago mp={data.mp} webhook={data.webhook_url} onSaved={load} />
      <div className={card}>
        <p className="font-semibold flex items-center gap-2"><Users className="h-4 w-4 text-fuchsia-300" /> Suas empresas</p>
        {!data.clients.length && <p className="mt-2 text-xs text-slate-500">Ninguém se cadastrou pelo seu link ainda.</p>}
        <div className="mt-2 divide-y divide-white/[0.06]">
          {data.clients.map((c) => (
            <div key={c.id} data-testid={`reseller-client-${c.id}`} className="py-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">{c.company} <span className="ml-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300">{ST[c.status] || c.status}</span></p>
                <p className="text-[11px] text-slate-400">{c.owner_name} · {c.phone} · {c.email}</p>
                <p className="text-[11px] text-slate-500">Cadastro {d(c.created_at)} · teste até {d(c.trial_ends_at)} · último pagamento {d(c.last_payment_at)} · {brl(c.price_cents)}/mês</p>
              </div>
              {c.status === "suspended" ? <button type="button" data-testid={`reseller-reactivate-${c.id}`} onClick={() => act(c, "reactivate")} className="h-8 rounded-md border border-emerald-500/40 px-3 text-xs text-emerald-300">Reativar</button>
                : c.status !== "cancelled" && <button type="button" data-testid={`reseller-suspend-${c.id}`} onClick={() => act(c, "suspend")} className="h-8 rounded-md border border-amber-400/40 px-3 text-xs text-amber-300">Suspender</button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
