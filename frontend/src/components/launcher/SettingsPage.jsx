import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2, CreditCard, MessageCircle, Sparkles, ShieldCheck, Check, Copy, KeyRound } from "lucide-react";
import { API } from "@/lib/api";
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

const Hook = ({ url, testId }) => (
  <div className="flex gap-2 items-center"><code data-testid={testId} className="flex-1 truncate rounded-lg bg-[var(--lb-input)] border border-[var(--lb-line)] px-3 py-2 text-xs">{url}</code>
    <button type="button" data-testid={`${testId}-copy`} onClick={() => { navigator.clipboard.writeText(url); toast.success("Endereço copiado"); }} className="p-2 text-[var(--lb-muted)] hover:text-[var(--lb-accent)]"><Copy className="h-4 w-4" /></button></div>
);

function BillingTab({ s, set, save }) {
  const { company } = useLb();
  const b = s.billing;
  const on = { pix: b.tv_mode !== "auto", mp: b.mp_on, asaas: b.asaas_on };
  const mode = (n) => (n.pix ? (n.mp || n.asaas ? "both" : "pix_key") : "auto");
  const toggle = (k) => {
    const n = { ...on, [k]: !on[k] };
    set({ ...s, billing: { ...b, mp_on: n.mp, asaas_on: n.asaas, tv_mode: mode(n) } });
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
        <p className="text-xs text-[var(--lb-muted)]">A TV mostra o QR Code da chave <b>{s.profile.pix || "(cadastre em Perfil)"}</b>{s.profile.pix_type ? ` (${PIX_LABEL[s.profile.pix_type]})` : " — informe o tipo de pix em Perfil para o QR Code sair certo"} com o valor do plano.
          Sem API o pagamento não é confirmado sozinho: depois de receber o comprovante, use "Confirmar pagamento (baixa manual)" no cliente.</p></div>}
      {on.mp && <div className="border-t border-[var(--lb-line)] pt-4 space-y-2"><h4 className="font-bold">API Mercado Pago</h4>
        <Field f={{ k: "billing-mp_public", label: "Public Key (produção)" }} v={b.mp_public} set={(v) => fb("mp_public", v)} />
        <Field f={{ k: "billing-mp_token", label: "Access Token (produção)", t: "password" }} v={b.mp_token} set={(v) => fb("mp_token", v)} />
        <ol className="text-xs text-[var(--lb-muted)] list-decimal pl-4 space-y-0.5"><li>Entre em mercadopago.com.br/developers e abra Suas integrações.</li><li>Crie ou escolha uma aplicação e abra Credenciais de produção.</li><li>Copie o Access Token e cole acima.</li></ol>
        <p className="text-xs text-[var(--lb-muted)]">Opcional, para liberar na hora: em Suas integrações → Webhooks, cadastre o endereço abaixo com o evento Pagamentos.</p>
        <Hook testId="lb-hook-mp" url={`${API}/launcher/${company}/mp_notificar`} />
        <p className="text-xs text-[var(--lb-muted)]">Com a API ativa, quando o cliente paga um plano, o vencimento do dispositivo muda sozinho (e o cliente também pode tocar em RECARREGAR na TV).</p></div>}
      {on.asaas && <div className="border-t border-[var(--lb-line)] pt-4 space-y-2"><h4 className="font-bold">API ASAAS</h4>
        <Field f={{ k: "billing-asaas_key", label: "Chave de API do Asaas", t: "password" }} v={b.asaas_key} set={(v) => fb("asaas_key", v)} />
        <p className="text-xs text-[var(--lb-muted)]">No Asaas: Integrações → Chave de API → Gerar chave. Cole a chave acima (deixe como está para não alterar).</p>
        <p className="text-xs text-[var(--lb-muted)]">Webhook: em Integrações → Webhooks, cadastre o endereço abaixo (API v3, token de autenticação em branco, envio sequencial NÃO, marque todas as opções de cobranças).</p>
        <Hook testId="lb-hook-asaas" url={`${API}/launcher/${company}/pixasaas_notificar`} /></div>}
      <button data-testid="lb-billing-save" className={btnMain} onClick={() => save({ ...s, billing: { ...b, tv_mode: mode(on) } })}>Salvar configurações</button>
    </Card>
  );
}

const NOTICES = [["charge24", "Cobrança 24 h antes do vencimento"], ["paid", "Pagamento recebido"], ["new_reseller", "Nova revenda"], ["credits", "Alteração de créditos"]];

function WhatsAppTab({ s, set, save, owner }) {
  const { client } = useLb();
  const [wa, setWa] = useState(null);
  const [calls, setCalls] = useState(null);
  useEffect(() => { client.get("/whatsapp").then((r) => { setWa(r.data); setCalls(r.data.calls); }).catch(() => {}); }, [client]);
  const saveCalls = async () => { try { setCalls((await client.put("/whatsapp/calls", calls)).data); toast.success("Chamadas salvas"); } catch (e) { toast.error(errMsg(e)); } };
  const ok = wa?.status === "connected";
  return (
    <div className="space-y-4">
      <Card data-testid="lb-wa-status" className="flex flex-wrap items-center gap-3">
        <span className={`h-3 w-3 rounded-full ${ok ? "bg-emerald-400" : "bg-rose-400"}`} />
        <div className="flex-1"><p className="font-bold">{ok ? "Conectado" : "Desativado"}</p>
          <p className="text-xs text-[var(--lb-muted)]">{ok ? `Número conectado: ${wa.phone || "—"}` : "Conecte o WhatsApp escaneando o QR Code em Aparelhos conectados no celular."}</p></div>
        {owner && <a data-testid="lb-wa-connect" href="/conexao" className={btnMain}>{ok ? "Ver conexão" : "Conectar WhatsApp"}</a>}
      </Card>
      {owner && calls && <Card data-testid="lb-wa-calls" className="space-y-3">
        <h3 className="text-lg font-bold">Rejeitar chamadas</h3>
        <Field f={{ k: "wa-calls-block", label: "Rejeitar chamadas automaticamente enviando um texto", t: "switch" }} v={calls.block} set={(v) => setCalls({ ...calls, block: v })} />
        <Field f={{ k: "wa-calls-message", label: "Texto enviado para quem liga (mínimo 16 caracteres)", t: "textarea" }} v={calls.message} set={(v) => setCalls({ ...calls, message: v })} />
        <p className="text-[11px] text-amber-500">Em alguns telefones a rejeição de chamadas pode falhar.</p>
        <button data-testid="lb-wa-calls-save" className={btnMain} onClick={saveCalls}>Salvar chamadas</button>
      </Card>}
      {owner && <WaQueue />}
      <SectionTab testId="lb-set-whatsapp" title="Avisos automáticos" sub="Cada aviso liga/desliga. Só recebem cobrança os clientes com telefone e plano cadastrados." sec="notices" s={s} set={set} save={save}
        fields={[...NOTICES.map(([k, l]) => [k, l, "switch"]), ["admin_phone", "Seu WhatsApp para receber os avisos"]]} />
    </div>
  );
}

function WaQueue() {
  const { client } = useLb();
  const [rows, setRows] = useState([]);
  useEffect(() => { client.get("/whatsapp/queue").then((r) => setRows(r.data)).catch(() => {}); }, [client]);
  const tone = { sent: "text-emerald-400", failed: "text-rose-400", sending: "text-amber-400" };
  return (
    <Card data-testid="lb-wa-queue" className="space-y-2">
      <h3 className="text-lg font-bold">Fila de envios</h3>
      {!rows.length && <p className="text-sm text-[var(--lb-muted)]">Nenhum aviso enviado ainda.</p>}
      {rows.map((x) => (
        <div key={x.id} className="flex gap-3 text-xs border-b border-[var(--lb-line)] pb-1.5">
          <span className={`w-16 font-bold ${tone[x.status]}`}>{{ sent: "Enviado", failed: "Falhou", sending: "Enviando" }[x.status]}</span>
          <span className="w-32 truncate">{x.name || x.to}</span><span className="flex-1 truncate text-[var(--lb-muted)]">{x.text}</span>
          <span className="text-[var(--lb-muted)]">{new Date(x.at).toLocaleString("pt-BR")}</span></div>))}
    </Card>
  );
}

function ApiTab() {
  const { client, company } = useLb();
  const [k, setK] = useState(null);
  const [fresh, setFresh] = useState("");
  const load = () => client.get("/api-key").then((r) => setK(r.data)).catch(() => {});
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const gen = async () => { if (k?.active && !window.confirm("Gerar uma nova chave? A chave atual deixa de funcionar.")) return; setFresh((await client.post("/api-key")).data.key); load(); };
  const revoke = async () => { if (window.confirm("Revogar a chave? Os sistemas que usam ela param de funcionar.")) { await client.delete("/api-key"); setFresh(""); load(); toast.success("Chave revogada"); } };
  const base = `${API}/launcher/${company}/ext`;
  return (
    <Card data-testid="lb-set-api" className="space-y-3 text-sm">
      <h3 className="text-lg font-bold">API Externa</h3>
      <p className="text-[var(--lb-muted)]">Outros sistemas (bot, loja, painel IPTV) consultam e renovam clientes com esta chave, enviada no cabeçalho <code>X-API-Key</code>.</p>
      <p data-testid="lb-api-status">{k?.active ? <>Chave ativa: <b className="font-mono">{k.hint}</b> (criada {new Date(k.created_at).toLocaleString("pt-BR")})</> : "Nenhuma chave ativa."}</p>
      {fresh && <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-3"><p className="text-xs text-amber-500 mb-1">Copie agora: a chave completa só aparece uma vez.</p><Hook testId="lb-api-key" url={fresh} /></div>}
      <div className="flex gap-2"><button data-testid="lb-api-generate" className={btnMain} onClick={gen}>{k?.active ? "Gerar nova chave" : "Gerar chave"}</button>
        {k?.active && <button data-testid="lb-api-revoke" onClick={revoke} className="rounded-md border border-rose-500/50 px-3 text-rose-400 text-sm">Revogar</button>}</div>
      <div className="text-xs space-y-1 text-[var(--lb-muted)]"><p><b>GET</b> {base}/devices/&#123;codigo&#125; — situação e vencimento</p>
        <p><b>POST</b> {base}/devices/&#123;codigo&#125;/renew — corpo opcional {"{"}"plan_id": "..."{"}"}; soma os dias do plano na validade</p></div>
    </Card>
  );
}

function SectionTab({ title, sub, sec, fields, s, set, save, testId }) {
  return (
    <Card data-testid={testId} className="space-y-3">
      <div><h3 className="text-lg font-bold">{title}</h3><p className="text-sm text-[var(--lb-muted)]">{sub}</p></div>
      {fields.map(([k, label, t]) => <Field key={k} f={{ k: `${sec}-${k}`, label, t }} v={s[sec][k]} set={(v) => set({ ...s, [sec]: { ...s[sec], [k]: v } })} />)}
      <button data-testid={`${testId}-save`} className={btnMain} onClick={() => save(s)}>Salvar configurações</button>
    </Card>
  );
}

export function SettingsPage({ me, initialTab = "profile", onSaved }) {
  const { client } = useLb();
  const [s, setS] = useState(null);
  const [tab, setTab] = useState(initialTab);
  useEffect(() => { client.get("/settings").then((r) => setS(r.data)).catch(() => {}); }, [client]);
  useEffect(() => setTab(initialTab), [initialTab]);
  const save = async (body, newPassword) => {
    try { setS((await client.put("/settings", { ...body, ...(newPassword ? { new_password: newPassword } : {}) })).data); toast.success("Configurações salvas"); onSaved?.(); return true; }
    catch (e) { toast.error(errMsg(e)); return false; }
  };
  const admin = me.kind === "root" && me.is_admin;
  const tabs = [["profile", "Perfil da minha empresa", Building2], ["billing", "Cobranças & Pagamentos", CreditCard], ["whatsapp", "API do WhatsApp", MessageCircle],
    ["brand", "Personalizar sistema", Sparkles], ...(admin ? [["api", "API Externa", KeyRound], ["admin", "Administração", ShieldCheck]] : [])];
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
          {tab === "whatsapp" && <WhatsAppTab s={s} set={setS} save={save} owner={me.kind === "root"} />}
          {tab === "brand" && <SectionTab testId="lb-set-brand" title="Personalizar sistema" sub="Nome, logomarca e cor que aparecem no painel e na TV." sec="branding" s={s} set={setS} save={save}
            fields={[["name", "Nome do sistema"], ["logo_file_id", "Logomarca", "image"], ["color", "Cor principal", "color"]]} />}
        </>}
        {tab === "admin" && admin && <AdminPanel me={me} />}
        {tab === "api" && admin && <ApiTab />}
      </div>
    </div>
  );
}
