import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2, CreditCard, MessageCircle, Sparkles, ShieldCheck, Check } from "lucide-react";
import { useLb, Card, Field, errMsg, btnMain, inputCls } from "@/components/launcher/shared";
import { AdminPanel } from "@/components/launcher/Extras";
import { PageHead } from "@/components/launcher/Shell";

const PIX_TYPES = [["", "Manter atual"], ["cpf", "CPF"], ["cnpj", "CNPJ"], ["email", "EMAIL"], ["random", "CHAVE ALEATÓRIA"], ["phone", "CELULAR"]];
const PIX_LABEL = Object.fromEntries(PIX_TYPES.slice(1));
const KEEP = "ATENÇÃO: Se não deseja alterar basta deixar este campo em branco.";
const PROFILE = [["store", "Nome"], ["phone", "Telefone (DDD + NÚMERO)"], ["email", "E-mail de contato"], ["pix", "Chave pix"], ["city", "Cidade (aparece no Pix)"], ["hours", "Horário de atendimento"]];

function ProfileTab({ s, save, reseller }) {
  const [f, setF] = useState({});
  const p = s.profile;
  const submit = async () => {
    const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== "new_password" && v !== ""));
    if (!Object.keys(changed).length && !f.new_password) return toast.info("Nada para alterar");
    if (await save({ ...s, profile: { ...p, ...changed } }, f.new_password)) setF({});
  };
  return (
    <Card data-testid="lb-set-profile" className="space-y-4">
      <div><h3 className="text-lg font-bold">Perfil da minha empresa</h3>
        <p className="text-sm text-[var(--lb-muted)]">Nome, telefone, chave pix e horário de atendimento aparecem para o cliente nas telas de cobrança da TV Box.</p></div>
      <div data-testid="lb-profile-current" className="rounded-xl bg-[var(--lb-hover)] p-4 text-sm space-y-0.5">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--lb-muted)] mb-2">Dados atuais</p>
        <p><b>Nome:</b> {p.store || "—"}</p><p><b>Telefone:</b> {p.phone || "—"}</p><p><b>E-mail:</b> {p.email || "—"}</p>
        <p><b>Chave pix:</b> <span className="font-mono">{p.pix || "—"}</span>{p.pix_type && ` (${PIX_LABEL[p.pix_type]})`}</p>
        <p><b>Cidade:</b> {p.city || "—"}</p><p><b>Horário de atendimento:</b> {p.hours || "—"}</p>
      </div>
      {PROFILE.map(([k, label]) => (
        <label key={k} className="block text-xs font-semibold text-[var(--lb-muted)]">{label}
          <input data-testid={`lb-profile-${k}`} value={f[k] || ""} placeholder={p[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={`${inputCls} mt-1 placeholder:text-[var(--lb-muted)] placeholder:opacity-60`} />
          <span className="block mt-1 text-[11px] font-normal text-amber-500">{KEEP}</span></label>))}
      <label className="block text-xs font-semibold text-[var(--lb-muted)]">Tipo de pix
        <select data-testid="lb-profile-pix_type" value={f.pix_type || ""} onChange={(e) => setF({ ...f, pix_type: e.target.value })} className={`${inputCls} mt-1`}>
          {PIX_TYPES.map(([v, l]) => <option key={v} value={v}>{v ? l : `Manter atual${p.pix_type ? ` (${PIX_LABEL[p.pix_type]})` : ""}`}</option>)}</select>
        <span className="block mt-1 text-[11px] font-normal text-amber-500">{KEEP}</span></label>
      {reseller && <label className="block text-xs font-semibold text-[var(--lb-muted)]">Nova senha (mínimo 5 caracteres)
        <input data-testid="lb-profile-new_password" type="password" value={f.new_password || ""} onChange={(e) => setF({ ...f, new_password: e.target.value })} className={`${inputCls} mt-1`} autoComplete="new-password" />
        <span className="block mt-1 text-[11px] font-normal text-amber-500">{KEEP}</span></label>}
      <button data-testid="lb-profile-save" className={btnMain} onClick={submit}>ALTERAR DADOS</button>
    </Card>
  );
}

const WAYS = [["pix", "Chave pix direta em seu banco", "O cliente paga direto na sua conta e você dá baixa"], ["mp", "API Mercado Pago", "Pagamento automático com liberação na hora"], ["asaas", "API ASAAS", "Pagamento automático via Asaas"]];

function BillingTab({ s, set, save }) {
  const b = s.billing;
  const on = { pix: b.tv_mode !== "auto", mp: b.mp_on, asaas: b.asaas_on };
  const toggle = (k) => {
    const n = { ...on, [k]: !on[k] };
    const api = n.mp || n.asaas;
    set({ ...s, billing: { ...b, mp_on: n.mp, asaas_on: n.asaas, tv_mode: n.pix ? (api ? "both" : "pix_key") : "auto" } });
  };
  const fb = (k, v) => set({ ...s, billing: { ...b, [k]: v } });
  return (
    <Card data-testid="lb-set-billing" className="space-y-4">
      <div><h3 className="text-lg font-bold">Cobranças & Pagamentos</h3><p className="text-sm text-[var(--lb-muted)]">Escolha como seus clientes pagam na tela da TV. Pode marcar a chave pix junto com uma API: o cliente escolhe.</p></div>
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--lb-muted)]">Opções</p>
      <div className="grid sm:grid-cols-3 gap-3">{WAYS.map(([k, t, d]) => (
        <button key={k} data-testid={`lb-pay-way-${k}`} onClick={() => toggle(k)}
          className={`relative text-left rounded-xl border p-3 transition-colors ${on[k] ? "border-[var(--lb-accent)] bg-[var(--lb-accent)]/10 ring-1 ring-[var(--lb-accent)]" : "border-[var(--lb-line)] hover:border-[var(--lb-muted)]"}`}>
          {on[k] && <Check className="absolute right-3 top-3 h-4 w-4 text-[var(--lb-accent)]" />}
          <p className="font-bold text-sm pr-5">{t}</p><p className="text-xs text-[var(--lb-muted)] mt-1">{d}</p></button>))}</div>
      {!on.pix && !on.mp && !on.asaas && <p className="text-xs text-amber-500">Nenhuma forma marcada: a TV não mostra como pagar.</p>}
      {on.pix && <div className="border-t border-[var(--lb-line)] pt-4 text-sm"><h4 className="font-bold">Chave pix direta</h4>
        <p className="text-xs text-[var(--lb-muted)]">A TV mostra o QR Code da chave <b>{s.profile.pix || "(cadastre em Perfil)"}</b> com o valor do plano. Depois de receber, use "Confirmar pagamento" no cliente.</p></div>}
      {on.mp && <div className="border-t border-[var(--lb-line)] pt-4 space-y-2"><h4 className="font-bold">API Mercado Pago</h4>
        <Field f={{ k: "billing-mp_token", label: "Access Token (produção)", t: "password" }} v={b.mp_token} set={(v) => fb("mp_token", v)} />
        <ol className="text-xs text-[var(--lb-muted)] list-decimal pl-4 space-y-0.5"><li>Entre em mercadopago.com.br/developers e abra Suas integrações.</li><li>Crie ou escolha uma aplicação e abra Credenciais de produção.</li><li>Copie o Access Token e cole acima.</li></ol>
        <p className="text-xs text-[var(--lb-muted)]">Com a API ativa, quando o cliente paga um plano, o vencimento do dispositivo muda sozinho.</p></div>}
      {on.asaas && <div className="border-t border-[var(--lb-line)] pt-4 space-y-2"><h4 className="font-bold">API ASAAS</h4>
        <Field f={{ k: "billing-asaas_key", label: "Chave de API do Asaas", t: "password" }} v={b.asaas_key} set={(v) => fb("asaas_key", v)} />
        <p className="text-xs text-[var(--lb-muted)]">No Asaas: Integrações → Chave de API → Gerar chave. Cole a chave acima.</p></div>}
      <button data-testid="lb-billing-save" className={btnMain} onClick={() => save(s)}>Salvar configurações</button>
    </Card>
  );
}

const NOTICES = [["charge24", "Cobrança 24 h antes do vencimento"], ["paid", "Pagamento recebido"], ["new_reseller", "Nova revenda"], ["credits", "Alteração de créditos"]];

function SectionTab({ title, sub, sec, fields, s, set, save, testId }) {
  return (
    <Card data-testid={testId} className="space-y-3">
      <div><h3 className="text-lg font-bold">{title}</h3><p className="text-sm text-[var(--lb-muted)]">{sub}</p></div>
      {fields.map(([k, label, t]) => <Field key={k} f={{ k: `${sec}-${k}`, label, t }} v={s[sec][k]} set={(v) => set({ ...s, [sec]: { ...s[sec], [k]: v } })} />)}
      <button data-testid={`${testId}-save`} className={btnMain} onClick={() => save(s)}>Salvar configurações</button>
    </Card>
  );
}

export function SettingsPage({ me, initialTab = "profile" }) {
  const { client } = useLb();
  const [s, setS] = useState(null);
  const [tab, setTab] = useState(initialTab);
  useEffect(() => { client.get("/settings").then((r) => setS(r.data)).catch(() => {}); }, [client]);
  useEffect(() => setTab(initialTab), [initialTab]);
  const save = async (body, newPassword) => {
    try { setS((await client.put("/settings", { ...body, ...(newPassword ? { new_password: newPassword } : {}) })).data); toast.success("Configurações salvas"); return true; }
    catch (e) { toast.error(errMsg(e)); return false; }
  };
  const admin = me.kind === "root" && me.is_admin;
  const tabs = [["profile", "Perfil da minha empresa", Building2], ["billing", "Cobranças & Pagamentos", CreditCard], ["whatsapp", "API do WhatsApp", MessageCircle],
    ["brand", "Personalizar sistema", Sparkles], ...(admin ? [["admin", "Administração", ShieldCheck]] : [])];
  return (
    <div>
      <PageHead title="Configurações" sub="Perfil, cobranças, avisos e personalização" />
      <div className="flex flex-wrap gap-2 mb-4">{tabs.map(([k, l, I]) => (
        <button key={k} data-testid={`lb-set-tab-${k}`} onClick={() => setTab(k)}
          className={`rounded-full border px-3.5 py-1.5 text-sm inline-flex items-center gap-1.5 transition-colors ${tab === k ? "bg-[var(--lb-accent)] border-[var(--lb-accent)] text-[#05202a] font-semibold" : "border-[var(--lb-line)] text-[var(--lb-muted)] hover:text-[var(--lb-text)]"}`}>
          <I className="h-4 w-4" />{l}</button>))}</div>
      <div className="max-w-3xl">
        {!s && tab !== "admin" ? <p className="text-sm text-[var(--lb-muted)]">Carregando…</p> : <>
          {tab === "profile" && <ProfileTab s={s} save={save} reseller={me.kind !== "root"} />}
          {tab === "billing" && <BillingTab s={s} set={setS} save={save} />}
          {tab === "whatsapp" && <SectionTab testId="lb-set-whatsapp" title="API do WhatsApp" sub="Os avisos saem pela conexão de WhatsApp do Pulse Zoom (menu Conexão)." sec="notices" s={s} set={setS} save={save}
            fields={[...NOTICES.map(([k, l]) => [k, l, "switch"]), ["admin_phone", "Seu WhatsApp para receber os avisos"]]} />}
          {tab === "brand" && <SectionTab testId="lb-set-brand" title="Personalizar sistema" sub="Nome, logomarca e cor que aparecem no painel e na TV." sec="branding" s={s} set={setS} save={save}
            fields={[["name", "Nome do sistema"], ["logo_file_id", "Logomarca", "image"], ["color", "Cor principal", "color"]]} />}
        </>}
        {tab === "admin" && admin && <AdminPanel me={me} />}
      </div>
    </div>
  );
}
