import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ListSelect } from "@/components/gestao/ListSelect";
import { fieldCls } from "@/components/gestao/shared";

export const F = ({ label, className = "", children }) => <div className={className}><Label className="text-xs text-slate-400">{label}</Label><div className="mt-1">{children}</div></div>;

const LISTS = { servers: "Servidores", plans: "Planos", devices: "Dispositivos", apps: "Aplicativos", sources: "Captação" };

// Shared by both tabs: a field backed by one of the editable lists.
export function ListField({ label, k, listKey, obj, set, lists, setLists, className = "col-span-6" }) {
  const endpoint = listKey === "payment_methods" ? "/gestao/payment-methods" : `/gestao/lists/${listKey}`;
  return (
    <F label={label} className={className}>
      <ListSelect testId={`gclient-${k}`} value={obj[k]} onChange={(v) => set(k, v)} items={lists[listKey] || []}
        onItems={(l) => setLists({ ...lists, [listKey]: l })} endpoint={endpoint} title={LISTS[listKey] || "Formas de pagamento"} />
    </F>
  );
}

export function PlanTab({ plan, setPlan, lists, setLists }) {
  const set = (k, v) => setPlan({ ...plan, [k]: v });
  const inp = (k, extra = {}) => <Input data-testid={`gclient-${k}`} value={plan[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={fieldCls} {...extra} />;
  const common = { obj: plan, set, lists, setLists };
  return (
    <div className="grid grid-cols-6 gap-3">
      <ListField label="Servidor" k="server" listKey="servers" {...common} />
      <ListField label="Plano" k="plan" listKey="plans" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Valor (R$)" className="col-span-6 sm:col-span-3">{inp("value", { inputMode: "decimal", placeholder: "0,00" })}</F>
      <ListField label="Forma de pagamento" k="payment_method" listKey="payment_methods" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Vencimento" className="col-span-6 sm:col-span-3">{inp("due_date", { type: "date" })}</F>
      <F label="Telas" className="col-span-2">{inp("screens", { inputMode: "numeric" })}</F>
      <F label="Custo total (R$)" className="col-span-2">{inp("total_cost", { inputMode: "decimal", placeholder: "0,00" })}</F>
      <F label="Créditos gastos" className="col-span-2">{inp("credits")}</F>
      <F label="Pix exclusivo do servidor" className="col-span-6"><Textarea data-testid="gclient-pix" rows={2} value={plan.pix || ""} onChange={(e) => set("pix", e.target.value)} className={fieldCls} /></F>
      <label className="col-span-6 flex items-start gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] p-3 cursor-pointer">
        <Switch data-testid="gclient-billing" checked={!!plan.billing} onCheckedChange={(v) => set("billing", v)} className="mt-0.5" />
        <span className="text-sm">Gerar cobrança no Financeiro<span className="block text-[11px] text-slate-400">Cria a mensalidade com o valor e o vencimento acima. Ao dar baixa, o vencimento avança conforme o plano (mensal, trimestral, semestral, anual) e a próxima é criada. Entra nos lembretes automáticos.</span></span>
      </label>
    </div>
  );
}

export function InfoTab({ info, setInfo, lists, setLists }) {
  const set = (k, v) => setInfo({ ...info, [k]: v });
  const inp = (k, extra = {}) => <Input data-testid={`gclient-${k}`} value={info[k] ?? ""} onChange={(e) => set(k, e.target.value)} className={fieldCls} {...extra} />;
  const common = { obj: info, set, lists, setLists };
  return (
    <div className="grid grid-cols-6 gap-3">
      <ListField label="Captação" k="source" listKey="sources" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Indicado por" className="col-span-6 sm:col-span-3">{inp("referred_by")}</F>
      <ListField label="Dispositivo" k="device" listKey="devices" {...common} />
      <ListField label="Aplicativo" k="app" listKey="apps" className="col-span-6 sm:col-span-3" {...common} />
      <F label="Vencimento do aplicativo" className="col-span-6 sm:col-span-3">{inp("app_due", { type: "date" })}</F>
      <F label="Mac" className="col-span-6 sm:col-span-3">{inp("mac", { placeholder: "00:00:00:00:00:00 (opcional)" })}</F>
      <F label="Device key ou OTP code" className="col-span-6 sm:col-span-3">{inp("device_key", { placeholder: "Opcional" })}</F>
      <F label="Link m3u" className="col-span-6">{inp("m3u", { placeholder: "Opcional" })}</F>
    </div>
  );
}
