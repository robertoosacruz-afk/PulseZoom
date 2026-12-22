import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, MoreVertical, Loader2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, FormDialog, useLb, errMsg, btnMain, btnGhost, inputCls, brl, fmtD } from "@/components/launcher/shared";

const PL = { annual: "ANUAL", two_years: "2 ANOS" };

// Admin only: creates (or removes) credits in the main panel balance, without spending anything.
export function CreateCredits({ open, onClose, onDone, plan: initial = "annual" }) {
  const { client } = useLb();
  const [plan, setPlan] = useState(initial);
  const [qty, setQty] = useState(10);
  const [sign, setSign] = useState(1);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setPlan(initial); setQty(10); setSign(1); } }, [open, initial]);
  const go = async () => {
    const n = Math.floor(Number(qty));
    if (!n || n < 1) return toast.error("Informe a quantidade");
    setBusy(true);
    try { await client.post("/credits", { plan, qty: sign * n }); toast.success(`${n} crédito(s) ${PL[plan]} ${sign > 0 ? "criados" : "removidos"}`); onDone?.(); onClose(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="lb-create-credits" className="max-w-sm bg-[var(--lb-card,#111A2E)] border-[var(--lb-line,#1E2A44)] text-[var(--lb-text,#E2E8F0)]">
        <DialogHeader><DialogTitle>Criar créditos</DialogTitle></DialogHeader>
        <p className="text-xs text-[var(--lb-muted,#94A3B8)]">Como administrador, você cria os créditos no seu saldo e depois envia para as revendas ou usa para ativar clientes.</p>
        <div className="grid grid-cols-2 gap-2">{Object.entries(PL).map(([k, l]) => (
          <button key={k} data-testid={`lb-cc-plan-${k}`} onClick={() => setPlan(k)} className={`rounded-lg border py-2.5 text-sm font-bold transition-colors ${plan === k ? "border-[var(--lb-accent,#22D3EE)] bg-[var(--lb-accent,#22D3EE)] text-[#05202a]" : "border-[var(--lb-line,#1E2A44)]"}`}>{k === "annual" ? "1 ANO" : l}</button>))}</div>
        <div className="grid grid-cols-2 gap-2">{[[1, "Adicionar"], [-1, "Remover"]].map(([v, l]) => (
          <button key={v} data-testid={`lb-cc-sign-${v > 0 ? "add" : "remove"}`} onClick={() => setSign(v)} className={`rounded-lg border py-2 text-sm transition-colors ${sign === v ? (v > 0 ? "border-emerald-500 text-emerald-400" : "border-rose-500 text-rose-400") : "border-[var(--lb-line,#1E2A44)] text-[var(--lb-muted,#94A3B8)]"}`}>{l}</button>))}</div>
        <label className="block text-xs text-[var(--lb-muted,#94A3B8)]">Quantidade
          <input data-testid="lb-cc-qty" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} mt-1`} /></label>
        <button data-testid="lb-cc-submit" disabled={busy} onClick={go} className={btnMain}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{sign > 0 ? "Criar" : "Remover"} {Math.max(0, Math.floor(Number(qty)) || 0)} crédito(s) {plan === "annual" ? "1 ANO" : "2 ANOS"}</button>
      </DialogContent>
    </Dialog>
  );
}

function BuyCredits({ me, onDone }) {
  const { client } = useLb();
  const [plan, setPlan] = useState("annual");
  const [qty, setQty] = useState(1);
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const provs = me.buy_providers || (me.buy_enabled ? ["mp"] : []);
  const [prov, setProv] = useState(provs[0] || "mp");
  const [cpf, setCpf] = useState("");
  useEffect(() => {
    if (!order) return;
    const t = setInterval(async () => {
      const r = await client.get(`/credits/orders/${order.order_id}`).catch(() => null);
      if (r?.data.status === "paid") { clearInterval(t); toast.success("Pagamento aprovado: créditos lançados"); setOrder(null); onDone(); }
    }, 5000);
    return () => clearInterval(t);
  }, [order, client, onDone]);
  if (!provs.length || me.kind === "root") return null;
  const buy = async () => {
    setBusy(true);
    try { setOrder((await client.post("/credits/buy", { plan, qty, provider: prov, cpf })).data); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div data-testid="lb-buy-credits" className="rounded-xl border border-sky-400/30 bg-sky-400/[0.04] p-3 space-y-2">
      <p className="text-sm font-semibold text-sky-200">Comprar créditos</p>
      <div className="flex flex-wrap gap-2 items-center">
        <select data-testid="lb-buy-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className={`${inputCls} !w-40`}>
          {Object.entries(PL).map(([k, l]) => <option key={k} value={k}>{l} · {brl(me.prices[k])}</option>)}</select>
        {provs.length > 1 && <select data-testid="lb-buy-provider" value={prov} onChange={(e) => setProv(e.target.value)} className={`${inputCls} !w-44`}>
          <option value="mp">Pix (Mercado Pago)</option><option value="asaas">Pix ou boleto (Asaas)</option></select>}
        {prov === "asaas" && <input data-testid="lb-buy-cpf" value={cpf} onChange={(e) => setCpf(e.target.value)} placeholder="CPF ou CNPJ" className={`${inputCls} !w-40`} />}
        <input data-testid="lb-buy-qty" type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} className={`${inputCls} !w-20`} />
        <button data-testid="lb-buy-btn" disabled={busy || !me.prices[plan]} onClick={buy} className={btnMain}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} {prov === "asaas" ? "Gerar cobrança" : "Gerar Pix"} {brl(me.prices[plan] * qty)}</button>
      </div>
      <Dialog open={!!order} onOpenChange={(o) => !o && setOrder(null)}>
        <DialogContent data-testid="lb-buy-qr" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-sm">
          <DialogHeader><DialogTitle>Pague o Pix · {order && brl(order.amount)}</DialogTitle></DialogHeader>
          {order?.qr_base64 && <img alt="QR Code Pix" className="mx-auto w-56 bg-white p-2 rounded" src={`data:image/png;base64,${order.qr_base64}`} />}
          <textarea readOnly value={order?.qr_code || ""} className={`${inputCls} h-20 py-2 text-[10px]`} />
          {order?.qr_code && <button data-testid="lb-buy-copy" className={btnGhost} onClick={() => { navigator.clipboard.writeText(order.qr_code); toast.success("Copiado"); }}>Copiar código Pix</button>}
          {order?.invoice_url && <a data-testid="lb-buy-invoice" href={order.invoice_url} target="_blank" rel="noreferrer" className={btnMain}>Abrir fatura (Pix ou boleto)</a>}
          <p className="text-xs text-slate-400">Os créditos entram sozinhos assim que o pagamento for aprovado.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function Resellers({ me, onChanged }) {
  const { client } = useLb();
  const [rows, setRows] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => client.get("/resellers").then((r) => setRows(r.data)).catch(() => {}), [client]);
  useEffect(() => { load(); }, [load]);
  const done = () => { load(); onChanged(); };
  const credits = async (r, sign) => {
    const plan = window.prompt("Tipo de crédito: 1 = ANUAL, 2 = 2 ANOS", "1") === "2" ? "two_years" : "annual";
    const n = Number(window.prompt(`Quantos créditos ${PL[plan]} ${sign > 0 ? "adicionar" : "deduzir"}?`, "1"));
    if (!n) return;
    try { await client.post(`/resellers/${r.id}/credits`, { plan, qty: sign * Math.abs(n) }); toast.success("Créditos atualizados"); done(); } catch (e) { toast.error(errMsg(e)); }
  };
  const patch = async (r, body, msg) => { try { await client.patch(`/resellers/${r.id}`, body); toast.success(msg); done(); } catch (e) { toast.error(errMsg(e)); } };
  const [cc, setCc] = useState(false);
  return (
    <div className="space-y-4">
      <Card data-testid="lb-credits">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="font-semibold mr-auto">Seus créditos</h3>
          {me.kind === "root" && me.is_admin && <button data-testid="lb-credits-launch" className={btnMain} onClick={() => setCc(true)}><Plus className="h-4 w-4" /> Criar créditos</button>}
          <CreateCredits open={cc} onClose={() => setCc(false)} onDone={done} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">
          <div className="rounded-xl bg-[#0A0D14] p-3"><p className="text-[11px] text-slate-500">ANUAL</p><p data-testid="lb-bal-annual" className="text-2xl font-extrabold text-emerald-300">{me.balance?.annual ?? 0}</p></div>
          <div className="rounded-xl bg-[#0A0D14] p-3"><p className="text-[11px] text-slate-500">2 ANOS</p><p data-testid="lb-bal-2y" className="text-2xl font-extrabold text-emerald-300">{me.balance?.two_years ?? 0}</p></div>
          {me.balance?.credits_until && <div className="rounded-xl bg-[#0A0D14] p-3"><p className="text-[11px] text-slate-500">Validade</p><p className="text-lg font-bold">{fmtD(me.balance.credits_until)}</p></div>}
        </div>
        <div className="mt-3"><BuyCredits me={me} onDone={done} /></div>
      </Card>
      <Card data-testid="lb-resellers">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold">Revendas e sub-revendas <span className="text-xs text-slate-500">({rows.length})</span></h3>
          <button data-testid="lb-reseller-add" className={btnMain} onClick={() => setEdit({ annual: 0, two_years: 0 })}><Plus className="h-4 w-4" /> Nova revenda</button>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {rows.length === 0 && <p className="text-xs text-slate-500 py-2">Nenhuma revenda.</p>}
          {rows.map((r) => (
            <div key={r.id} data-testid={`lb-reseller-${r.username}`} className="flex items-center gap-3 py-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{r.name} <span className="text-slate-500 font-normal">@{r.username}</span>{r.blocked && <span className="ml-2 text-[10px] text-rose-300">BLOQUEADA</span>}</p>
                <p className="text-[11px] text-slate-500">{r.annual} anual · {r.two_years} de 2 anos · {r.devices} cliente(s) · criada por {r.parent_name}</p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger data-testid={`lb-reseller-menu-${r.username}`} className="p-1.5 text-slate-400"><MoreVertical className="h-4 w-4" /></DropdownMenuTrigger>
                <DropdownMenuContent className="bg-[#111622] border-white/[0.08] text-slate-200">
                  <DropdownMenuItem data-testid="lb-rv-add" onClick={() => credits(r, 1)}>Adicionar créditos</DropdownMenuItem>
                  <DropdownMenuItem data-testid="lb-rv-deduct" onClick={() => credits(r, -1)}>Deduzir créditos</DropdownMenuItem>
                  <DropdownMenuItem data-testid="lb-rv-rename" onClick={() => { const n = window.prompt("Novo nome:", r.name); n && patch(r, { name: n }, "Nome alterado"); }}>Alterar nome</DropdownMenuItem>
                  <DropdownMenuItem data-testid="lb-rv-password" onClick={() => { const p = window.prompt("Nova senha (mínimo 5 caracteres):"); p && patch(r, { password: p }, "Senha alterada"); }}>Alterar senha</DropdownMenuItem>
                  <DropdownMenuItem data-testid="lb-rv-block" onClick={() => patch(r, { blocked: !r.blocked }, r.blocked ? "Desbloqueada" : "Bloqueada")}>{r.blocked ? "Desbloquear" : "Bloquear"}</DropdownMenuItem>
                  <DropdownMenuItem data-testid="lb-rv-delete" className="text-rose-300" onClick={async () => { if (window.confirm(`Excluir ${r.name}?`)) try { await client.delete(`/resellers/${r.id}`); done(); } catch (e) { toast.error(errMsg(e)); } }}>Excluir</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      </Card>
      {edit && <FormDialog open testId="lb-reseller-form" title="Nova revenda" initial={edit} onClose={() => setEdit(null)}
        steps={[{ title: "Login", keys: ["name", "username", "password", "phone"] }, { title: "Créditos", keys: ["annual", "two_years"] }]}
        fields={[{ k: "name", label: "Nome" }, { k: "username", label: "Login (mínimo 5, sem espaços)" }, { k: "password", label: "Senha (mínimo 5)", t: "password" },
          { k: "phone", label: "WhatsApp (avisos de créditos)" }, { k: "annual", label: "Créditos ANUAL iniciais (saem do seu saldo)", t: "number" },
          { k: "two_years", label: "Créditos 2 ANOS iniciais", t: "number" }]}
        onSubmit={async (v) => { await client.post("/resellers", v); toast.success("Revenda criada"); done(); }} />}
    </div>
  );
}
