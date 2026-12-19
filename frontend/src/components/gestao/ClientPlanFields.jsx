import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ListSelect } from "@/components/gestao/ListSelect";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { fieldCls, toCents, centsInput } from "@/components/gestao/shared";
import { ClientSearchField } from "@/components/gestao/ClientSearchField";
import { PlanPrices, priceFor } from "@/components/gestao/PlanPrices";
import { Copy } from "lucide-react";

const CopyBtn = ({ v, k, id }) => (
  <button type="button" data-testid={`gclient-form-copy-${id}`} disabled={!v} title={`Copiar ${k}`}
    onClick={() => navigator.clipboard.writeText(v).then(() => toast.success(`${k} copiado`)).catch(() => toast.error("Não foi possível copiar"))}
    className="shrink-0 h-9 w-9 grid place-items-center rounded-md border border-white/[0.1] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40 disabled:opacity-30 transition-colors"><Copy className="h-4 w-4" /></button>
);

export const F = ({ label, className = "", children }) => <div className={className}><Label className="text-xs text-slate-400">{label}</Label><div className="mt-1">{children}</div></div>;

const LISTS = { servers: "Servidores", plans: "Planos", devices: "Dispositivos", apps: "Aplicativos", sources: "Captação" };

// Shared by both tabs: a field backed by one of the editable lists.
export function ListField({ label, k, listKey, obj, set, lists, setLists, className = "col-span-6", note }) {
  const endpoint = listKey === "payment_methods" ? "/gestao/payment-methods" : `/gestao/lists/${listKey}`;
  return (
    <F label={label} className={className}>
      <ListSelect testId={`gclient-${k}`} value={obj[k]} onChange={(v) => set(k, v)} items={lists[listKey] || []}
        onItems={(l) => setLists({ ...lists, [listKey]: l })} endpoint={endpoint} title={LISTS[listKey] || "Formas de pagamento"} note={note} />
    </F>
  );
}

// Cost of each plan (one value): picking the plan fills "Custo total" by itself.
function PlanCost({ plan, costs, setCosts }) {
  const [v, setV] = useState("");
  useEffect(() => setV(costs[plan] != null ? centsInput(costs[plan]) : ""), [plan, costs]);
  if (!plan) return <p data-testid="gclient-plan-cost-hint" className="col-span-6 text-[11px] text-slate-500 rounded-lg border border-dashed border-white/[0.08] p-2.5">Escolha o plano para definir quanto ele custa para você. O custo entra no lucro.</p>;
  const save = () => api.put("/gestao/plan-costs", { costs: { ...costs, [plan]: v === "" ? 0 : toCents(v) } })
    .then((r) => { setCosts(r.data); toast.success(`Custo do plano ${plan} salvo`); }).catch(() => toast.error("Não foi possível salvar o custo"));
  return (
    <div data-testid="gclient-plan-cost-box" className="col-span-6 flex flex-wrap items-end gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
      <F label={`Custo do plano "${plan}" (R$)`} className="w-44"><Input data-testid="gclient-plan-cost" value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="0,00" className={fieldCls} /></F>
      <button type="button" data-testid="gclient-plan-cost-save" onClick={save} className="h-9 rounded-md border border-emerald-500/40 px-3 text-xs text-emerald-300 hover:bg-emerald-500/10">Salvar custo do plano</button>
      <p className="text-[11px] text-slate-500 basis-full">Fica guardado no plano: todo cliente novo com este plano já recebe o custo total automático.</p>
    </div>
  );
}

export function PlanTab({ plan, setPlan, lists, setLists }) {
  const [costs, setCosts] = useState({});
  const [prices, setPrices] = useState({});
  const [auto, setAuto] = useState(null); // last Valor filled from the price table (cleared again if the new plan/telas has no price)
  useEffect(() => {
    api.get("/gestao/plan-costs").then((r) => setCosts(r.data)).catch(() => {});
    api.get("/gestao/plan-prices").then((r) => setPrices(r.data)).catch(() => {});
  }, []);
  const set = (k, v) => {
    const next = k === "plan" && costs[v] != null ? { ...plan, plan: v, total_cost: centsInput(costs[v]) } : { ...plan, [k]: v };
    if (k !== "plan" && k !== "screens") { if (k === "value") setAuto(null); return setPlan(next); }
    const price = priceFor(prices, next.plan, next.screens);
    setAuto(price);
    setPlan(price ? { ...next, value: price } : auto && next.value === auto ? { ...next, value: "" } : next);
  };
  const setPricesFill = (pr) => { setPrices(pr); setPlan((p) => { const v = priceFor(pr, p.plan, p.screens); if (v) setAuto(v); return v ? { ...p, value: v } : p; }); };
  // functional update: keeps whatever was typed while the cost was being saved
  const setCostsFill = (c) => { setCosts(c); setPlan((p) => (p.plan && c[p.plan] != null ? { ...p, total_cost: centsInput(c[p.plan]) } : p)); };
  const inp = (k, extra = {}) => <Input data-testid={`gclient-${k}`} value={plan[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={fieldCls} {...extra} />;
  const common = { obj: plan, set, lists, setLists };
  return (
    <div className="grid grid-cols-6 gap-3">
      <ListField label="Servidor" k="server" listKey="servers" {...common} />
      <ListField label="Plano" k="plan" listKey="plans" className="col-span-6 sm:col-span-3" note={(m) => (costs[m] ? `custo R$ ${centsInput(costs[m])}` : "")} {...common} />
      <PlanCost plan={plan.plan} costs={costs} setCosts={setCostsFill} />
      <PlanPrices plan={plan.plan} prices={prices} setPrices={setPricesFill} />
      <F label="Valor (R$)" className="col-span-6 sm:col-span-3">{inp("value", { inputMode: "decimal", placeholder: "0,00" })}</F>
      <ListField label="Forma de pagamento" k="payment_method" listKey="payment_methods" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Vencimento" className="col-span-6 sm:col-span-3">{inp("due_date", { type: "date" })}</F>
      <F label="Dias do plano (opcional)" className="col-span-6 sm:col-span-3">{inp("period_days", { inputMode: "numeric", placeholder: "ex.: 120" })}
        <span className="block text-[10px] text-slate-500 mt-1">Ex.: trimestral com 1 mês grátis = 120. Vazio = segue o plano.</span></F>
      <F label="Telas" className="col-span-2">{inp("screens", { inputMode: "numeric" })}</F>
      <F label="Custo total (R$)" className="col-span-2">{inp("total_cost", { inputMode: "decimal", placeholder: "0,00" })}</F>
      <F label="Créditos gastos" className="col-span-2">{inp("credits")}</F>
      <label className="col-span-6 flex items-start gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] p-3 cursor-pointer">
        <Switch data-testid="gclient-billing" checked={!!plan.billing} onCheckedChange={(v) => set("billing", v)} className="mt-0.5" />
        <span className="text-sm">Gerar cobrança no Financeiro<span className="block text-[11px] text-slate-400">Cria a mensalidade com o valor e o vencimento acima. Ao dar baixa, o vencimento avança conforme o plano (mensal, trimestral, semestral, anual) ou pelos "Dias do plano", se preenchido, e a próxima é criada. Entra nos lembretes automáticos.</span></span>
      </label>
    </div>
  );
}

// tap again to clear the choice
const Pills = ({ value, onChange, options, testId }) => (
  <div className="flex flex-wrap gap-2">
    {options.map(([v, text]) => (
      <button key={text} type="button" data-testid={`${testId}-${text.replace(/\W+/g, "-").toLowerCase()}`} onClick={() => onChange(value === v ? null : v)}
        className={`h-9 px-3 rounded-lg border text-sm transition-colors ${value === v ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-white/[0.08] text-slate-300 hover:border-white/20"}`}>{text}</button>
    ))}
  </div>
);

export function InfoTab({ info, setInfo, lists, setLists }) {
  const set = (k, v) => setInfo({ ...info, [k]: v });
  const inp = (k, extra = {}) => <Input data-testid={`gclient-${k}`} value={info[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={fieldCls} {...extra} />;
  const common = { obj: info, set, lists, setLists };
  return (
    <div className="grid grid-cols-6 gap-3">
      <ListField label="Captação" k="source" listKey="sources" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Indicado por" className="col-span-6 sm:col-span-3"><ClientSearchField value={info.referred_by} onChange={(v) => set("referred_by", v)} /></F>
      <ListField label="Dispositivo" k="device" listKey="devices" {...common} />
      <ListField label="Aplicativo" k="app" listKey="apps" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Vencimento do aplicativo" className="col-span-6 sm:col-span-3">{inp("app_due", { type: "date" })}</F>
      <F label="Mac" className="col-span-6 sm:col-span-3"><div className="flex gap-1.5">{inp("mac", { placeholder: "00:00:00:00:00:00 (opcional)" })}<CopyBtn v={info.mac} k="Mac" id="mac" /></div></F>
      <F label="Device key ou OTP code" className="col-span-6 sm:col-span-3"><div className="flex gap-1.5">{inp("device_key", { placeholder: "Opcional" })}<CopyBtn v={info.device_key} k="Device key" id="device-key" /></div></F>
      <F label="Tipo de cliente" className="col-span-6 sm:col-span-4"><Pills testId="gclient-type" value={info.client_type} onChange={(v) => set("client_type", v)}
        options={[["P2P", "P2P"], ["IPTV", "IPTV"], ["IPTV + P2P", "IPTV + P2P"]]} /></F>
      <F label="Possui ponto celular?" className="col-span-6 sm:col-span-2"><Pills testId="gclient-cell" value={info.has_cell_point} onChange={(v) => set("has_cell_point", v)}
        options={[[true, "Sim"], [false, "Não"]]} /></F>
      <F label="Data de cadastro" className="col-span-6 sm:col-span-2">{inp("signup_date", { type: "date" })}</F>
      <F label="Receber mensagens automáticas" className="col-span-6 sm:col-span-2">
        <label className="h-9 flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" data-testid="gclient-receive-messages" checked={!info.no_messages} onChange={(e) => set("no_messages", !e.target.checked)} className="accent-emerald-500 h-4 w-4" />
          {info.no_messages ? "Não recebe" : "Recebe"}
        </label>
      </F>
      <F label="Não receber mensagem até" className="col-span-6 sm:col-span-2">{inp("no_messages_until", { type: "date" })}</F>
      <F label="Até que horas" className="col-span-6 sm:col-span-2">{inp("no_messages_until_time", { type: "time", disabled: !info.no_messages_until })}
        <span className="block text-[10px] text-slate-500 mt-1">Vazio = o dia inteiro.</span></F>
    </div>
  );
}
