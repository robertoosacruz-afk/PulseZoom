import { useEffect, useState } from "react";
import { Settings2, Divide } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { brl, toCents, centsInput, fieldCls, methodCode, addDays, addMonths } from "@/components/gestao/shared";
import { ListManager } from "@/components/gestao/ListManager";

const MANAGE = "__manage";
const SUB_MONTHS = 12;

// unchanged inputs since an edited sale was loaded: keep its saved installments
export const planKey = (f, total) => [f.split, f.qty, f.prazo, f.first_due, f.splitMethod, total].join("|");

export const isSplitMethod = (m) => ["prazo", "assinatura"].includes(methodCode(m));

function MethodSelect({ value, onChange, methods, onManage, testId, small }) {
  return (
    <Select value={value} onValueChange={(v) => (v === MANAGE ? onManage() : onChange(v))}>
      <SelectTrigger data-testid={testId} className={`${fieldCls} ${small ? "h-9 text-xs" : ""}`}><SelectValue /></SelectTrigger>
      <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
        {methods.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
        {onManage && <><SelectSeparator className="bg-white/[0.08]" /><SelectItem value={MANAGE} data-testid={`${testId}-manage`}><span className="flex items-center gap-1.5"><Settings2 className="h-3.5 w-3.5" /> Editar formas de pagamento</span></SelectItem></>}
      </SelectContent>
    </Select>
  );
}

// Builds the installment rows: monthly when the gap is 30 days, otherwise every N days; cents remainder goes to the first.
export function buildPlan({ total, qty, prazo, firstDue, method, subscription }) {
  const n = subscription ? SUB_MONTHS : Math.max(1, qty);
  const base = subscription ? total : Math.floor(total / n);
  const rest = subscription ? 0 : total - base * n;
  return Array.from({ length: n }, (_, k) => ({
    due_date: Number(prazo) === 30 || subscription ? addMonths(firstDue, k) : addDays(firstDue, k * Math.max(1, Number(prazo) || 30)),
    method, amount: centsInput(base + (k === 0 ? rest : 0)), paid: false,
  }));
}

// changing the 1st due date moves the next installments to the same day, keeping the edited amounts
const shiftDates = (rows, first, prazo) => rows.map((r, k) => ({ ...r, due_date: Number(prazo) === 30 ? addMonths(first, k) : addDays(first, k * Math.max(1, Number(prazo) || 30)) }));

function PlanTable({ rows, onRows, methods, onFirstDue }) {
  const set = (i, patch) => (i === 0 && patch.due_date ? onFirstDue(patch.due_date) : onRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))));
  return (
    <div className="mt-3 overflow-x-auto">
      <div className="min-w-[460px] space-y-1.5">
        <div className="grid grid-cols-[24px_1.2fr_1.2fr_1fr_44px] gap-2 text-[11px] text-emerald-300/90 px-0.5"><span>#</span><span>Vencimento</span><span>Pagamento</span><span>Valor</span><span className="text-right">Pago?</span></div>
        {rows.map((r, i) => (
          <div key={i} data-testid={`gsale-plan-row-${i}`} className="grid grid-cols-[24px_1.2fr_1.2fr_1fr_44px] gap-2 items-center">
            <span className="text-xs text-slate-400">{i + 1}</span>
            <Input data-testid={`gsale-plan-due-${i}`} type="date" value={r.due_date} onChange={(e) => set(i, { due_date: e.target.value })} className={`${fieldCls} h-9 text-xs`} />
            <MethodSelect testId={`gsale-plan-method-${i}`} value={r.method} onChange={(method) => set(i, { method })} methods={methods} small />
            <Input data-testid={`gsale-plan-amount-${i}`} inputMode="decimal" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} className={`${fieldCls} h-9 text-xs`} />
            <input data-testid={`gsale-plan-paid-${i}`} type="checkbox" checked={r.paid} onChange={(e) => set(i, { paid: e.target.checked })} className="h-5 w-5 justify-self-end accent-emerald-500" />
          </div>
        ))}
      </div>
    </div>
  );
}

// Payment block of a sale (inspired by the user's previous system): discount in % or R$, method, and installments table.
export function PaymentSection({ f, setF, subtotal, total, methods, onMethods }) {
  const [managing, setManaging] = useState(false);
  const subscription = f.split && methodCode(f.splitMethod) === "assinatura";
  useEffect(() => {
    if (f.split) setF((x) => (x.keepPlan === planKey(x, total) ? x : { ...x, plan: buildPlan({ total, qty: x.qty, prazo: x.prazo, firstDue: x.first_due, method: x.splitMethod, subscription }) }));
  }, [f.split, f.qty, f.prazo, f.first_due, f.splitMethod, total, subscription]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // a % discount follows the products: recalculate when the subtotal changes
    if (f.discountPct) setF((x) => ({ ...x, discount: centsInput(Math.round((subtotal * (parseFloat(String(x.discountPct).replace(",", ".")) || 0)) / 100)) }));
  }, [subtotal]); // eslint-disable-line react-hooks/exhaustive-deps
  const planSum = (f.plan || []).reduce((t, r) => t + toCents(r.amount), 0);
  const splitEqual = () => setF((x) => { // same value in every installment; leftover cents go to the first
    const n = (x.plan || []).length, base = Math.floor(total / n), rest = total - base * n;
    return { ...x, plan: x.plan.map((r, k) => ({ ...r, amount: centsInput(base + (k === 0 ? rest : 0)) })) };
  });
  const setFirstDue = (first_due) => { if (!first_due) return; setF((x) => { const n = { ...x, first_due, plan: shiftDates(x.plan || [], first_due, subscription ? 30 : x.prazo) }; return { ...n, keepPlan: planKey(n, total) }; }); };
  const pickMain = (method) => setF({ ...f, method, ...(isSplitMethod(method) ? { split: true, splitMethod: method } : {}) });
  const setPct = (pct) => setF({ ...f, discountPct: pct, discount: pct ? centsInput(Math.round((subtotal * (parseFloat(String(pct).replace(",", ".")) || 0)) / 100)) : "" });
  return (
    <div className="space-y-3 rounded-xl border border-white/[0.07] p-3">
      <div>
        <Label className="text-xs text-slate-400">Desconto</Label>
        <div className="grid grid-cols-2 gap-3 mt-1">
          <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span><Input data-testid="gsale-discount-pct" inputMode="decimal" placeholder="0" value={f.discountPct} onChange={(e) => setPct(e.target.value)} className={`${fieldCls} pl-8`} /></div>
          <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">R$</span><Input data-testid="gsale-discount" inputMode="decimal" placeholder="0,00" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value, discountPct: "" })} className={`${fieldCls} pl-9`} /></div>
        </div>
      </div>
      {!f.split && <div><Label className="text-xs text-slate-400">Forma de pagamento</Label><div className="mt-1"><MethodSelect testId="gsale-payment" value={f.method} onChange={pickMain} methods={methods} onManage={() => setManaging(true)} /></div></div>}
      <div className="flex items-center justify-between rounded-lg bg-white/[0.02] px-3 py-2">
        <span className="text-sm">Parcelas</span>
        <Switch data-testid="gsale-split-toggle" checked={f.split} onCheckedChange={(split) => setF({ ...f, split, splitMethod: split ? (isSplitMethod(f.method) ? f.method : methods.find((m) => methodCode(m) === "prazo") || f.method) : f.splitMethod, method: !split && isSplitMethod(f.method) ? methods.find((m) => !isSplitMethod(m)) || f.method : f.method })} />
      </div>
      {f.split && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.04] p-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="col-span-2 sm:col-span-1"><Label className="text-[11px] text-slate-400">Pagamento</Label><div className="mt-1"><MethodSelect testId="gsale-split-method" value={f.splitMethod} onChange={(splitMethod) => setF({ ...f, splitMethod })} methods={methods} onManage={() => setManaging(true)} small /></div></div>
            {!subscription && <div><Label className="text-[11px] text-slate-400">Quantidade</Label><Input data-testid="gsale-installments" type="number" min={1} max={120} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value === "" ? "" : Math.min(120, Math.max(1, Number(e.target.value) || 1)) })} onBlur={() => f.qty === "" && setF({ ...f, qty: 1 })} onFocus={(e) => e.target.select()} className={`${fieldCls} h-9 mt-1`} /></div>}
            {!subscription && <div><Label className="text-[11px] text-slate-400">Prazo (dias)</Label><Input data-testid="gsale-prazo" type="number" min={1} value={f.prazo} onChange={(e) => setF({ ...f, prazo: Math.max(1, Number(e.target.value) || 30) })} className={`${fieldCls} h-9 mt-1`} /></div>}
            <div className={subscription ? "col-span-2 sm:col-span-3" : "col-span-2 sm:col-span-1"}><Label className="text-[11px] text-slate-400">1º vencimento</Label><Input data-testid="gsale-first-due" type="date" value={f.first_due} onChange={(e) => setFirstDue(e.target.value)} className={`${fieldCls} h-9 mt-1`} /></div>
          </div>
          {subscription
            ? <p data-testid="gsale-subscription-info" className="text-xs text-amber-200/90 mt-3">Assinatura de <b>{brl(total)}</b> por mês, sem data para acabar. Os próximos 12 meses ficam previstos no Financeiro e, perto do fim, o sistema gera mais 12 sozinho. Para parar, cancele a venda.</p>
            : <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                <p data-testid="gsale-plan-sum" className={`text-xs ${planSum === total ? "text-emerald-300" : "text-rose-300"}`}>Soma das parcelas: {brl(planSum)}{planSum !== total ? ` · falta ajustar ${brl(total - planSum)}` : " ✓"}</p>
                <button type="button" data-testid="gsale-split-equal" onClick={splitEqual} disabled={!total || !(f.plan || []).length}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 px-3 py-1 text-xs text-amber-200 hover:bg-amber-300/10 disabled:opacity-40 transition-colors"><Divide className="h-3.5 w-3.5" /> Dividir igualmente</button>
              </div>}
          <PlanTable rows={f.plan || []} onRows={(plan) => setF({ ...f, plan })} methods={methods} onFirstDue={setFirstDue} />
        </div>
      )}
      <ListManager open={managing} onOpenChange={setManaging} title="Formas de pagamento" endpoint="/gestao/payment-methods" testId="gpay-methods-manager"
        hint="Formas com “Parcel” ou “Assinatura” no nome abrem as parcelas." items={methods} onItems={(items, old, next) => { onMethods(items); if (old && f.method === old) setF({ ...f, method: next }); }} />
    </div>
  );
}
