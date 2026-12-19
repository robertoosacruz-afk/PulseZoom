import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, API } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { brl, toCents, centsInput, fieldCls, todayISO, methodCode, addMonths } from "@/components/gestao/shared";
import { ClientSearchField } from "@/components/gestao/ClientSearchField";
import { PaymentSection, planKey } from "@/components/gestao/PaymentSection";

const START = () => ({ client_id: "", items: [], discount: "", discountPct: "", method: "PIX", split: false, splitMethod: "Parcelamento", qty: 2, prazo: 30,
  plan: [], first_due: addMonths(todayISO(), 1), sale_date: todayISO(), valid_until: "", notes: "" });
const fromDoc = (d) => ({ ...START(), client_id: d.client_id, discount: d.discount_cents ? centsInput(d.discount_cents) : "", valid_until: d.valid_until || "", notes: d.notes || "",
  items: d.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, price: centsInput(i.unit_cents) })) });
const SPLIT = ["prazo", "assinatura"];
const fromSale = (d) => {
  const split = SPLIT.includes(d.payment), recs = d.receivables || [];
  const label = d.payment_label || (d.payment === "assinatura" ? "Assinatura" : split ? "Parcelamento" : "PIX");
  const f = { ...fromDoc(d), sale_date: d.sale_date, split, method: split ? "PIX" : label, splitMethod: split ? label : "Parcelamento",
    qty: recs.length || 1, first_due: recs[0]?.due_date || addMonths(d.sale_date, 1),
    plan: recs.map((r) => ({ due_date: r.due_date, method: r.method_label || label, amount: centsInput(r.amount_cents), paid: r.status === "paid" })) };
  return { ...f, keepPlan: split && recs.length ? planKey(f, d.total_cents) : null };
};

const Thumb = ({ photo }) => (
  <span className="h-8 w-8 shrink-0 rounded-md overflow-hidden bg-white/[0.05] inline-grid place-items-center">
    {photo ? <img src={`${API}/media/${photo.file_id}`} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />}
  </span>
);

function ItemRow({ it, i, onChange, onRemove }) {
  return (
    <div data-testid={`gsale-item-${i}`} className="grid grid-cols-12 gap-2 items-center">
      <p className="col-span-12 sm:col-span-5 text-sm truncate flex items-center gap-2"><Thumb photo={it.photo} />{it.name}</p>
      <Input data-testid={`gsale-item-qty-${i}`} type="number" min={1} value={it.qty} onChange={(e) => onChange({ ...it, qty: e.target.value === "" ? "" : Math.max(1, Number(e.target.value) || 1) })} onBlur={() => it.qty === "" && onChange({ ...it, qty: 1 })} onFocus={(e) => e.target.select()} className={`${fieldCls} col-span-3 sm:col-span-2 h-9`} />
      <Input data-testid={`gsale-item-price-${i}`} inputMode="decimal" value={it.price} onChange={(e) => onChange({ ...it, price: e.target.value })} className={`${fieldCls} col-span-5 sm:col-span-3 h-9`} />
      <p className="col-span-3 sm:col-span-1 text-xs text-right tabular-nums text-slate-300">{brl((Number(it.qty) || 0) * toCents(it.price))}</p>
      <button type="button" data-testid={`gsale-item-remove-${i}`} onClick={onRemove} className="col-span-1 text-slate-500 hover:text-rose-400 justify-self-end"><Trash2 className="h-4 w-4" /></button>
    </div>
  );
}

const Pick = ({ value, onChange, items, placeholder, testId, label }) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger data-testid={testId} className={fieldCls}><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
      {items.map((x) => <SelectItem key={x.id} value={x.id} data-testid={`${testId}-opt-${x.id}`}>{label(x)}</SelectItem>)}
    </SelectContent>
  </Select>
);

// mode "sale" registers a sale (optionally from an approved quote); mode "quote" creates/edits a quote.
export function SaleForm({ open, onOpenChange, onSaved, mode = "sale", source = null }) {
  const isQuote = mode === "quote";
  const [f, setF] = useState(START);
  const [clients, setClients] = useState([]);
  const [products, setProducts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState([]);
  useEffect(() => {
    if (!open) return;
    api.get("/gestao/payment-methods").then((r) => { setMethods(r.data); setF((x) => ({ ...x, method: r.data.includes(x.method) ? x.method : r.data[0] })); });
    setF(source?.edit ? fromSale(source) : source ? fromDoc(source) : START());
    api.get("/gestao/clients").then((r) => setClients(r.data));
    api.get("/gestao/products").then((r) => setProducts(r.data.filter((p) => p.active)));
  }, [open, source]);
  const addProduct = (pid) => { const p = products.find((x) => x.id === pid); setF({ ...f, items: [...f.items, { product_id: p.id, name: p.name, photo: p.photo, qty: 1, price: centsInput(p.price_cents) }] }); };
  const subtotal = f.items.reduce((s, it) => s + (Number(it.qty) || 0) * toCents(it.price), 0);
  const total = Math.max(subtotal - toCents(f.discount), 0);
  const save = async () => {
    if (!f.client_id) return toast.error("Escolha o cliente");
    if (!f.items.length) return toast.error("Adicione pelo menos um produto");
    setBusy(true);
    const items = f.items.map((it) => ({ product_id: it.product_id, qty: Number(it.qty) || 1, unit_cents: toCents(it.price) }));
    if (isQuote) {
      const body = { client_id: f.client_id, items, discount_cents: toCents(f.discount), valid_until: f.valid_until || null, notes: f.notes };
      try {
        source?.id ? await api.put(`/gestao/quotes/${source.id}`, body) : await api.post("/gestao/quotes", body);
        toast.success(source?.id ? "Orçamento atualizado" : "Orçamento criado"); onSaved(); onOpenChange(false);
      } catch (e) { toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Não foi possível salvar o orçamento"); }
      return setBusy(false);
    }
    const subscription = f.split && methodCode(f.splitMethod) === "assinatura";
    const plan = f.split ? f.plan.map((r) => ({ due_date: r.due_date, amount_cents: toCents(r.amount), method: r.method, paid: r.paid })) : null;
    if (plan && !subscription && plan.reduce((t, r) => t + r.amount_cents, 0) !== total) { setBusy(false); return toast.error("A soma das parcelas precisa ser igual ao total"); }
    const code = methodCode(f.method);
    const body = { quote_id: source?.quote ? source.id : undefined, client_id: f.client_id, items,
      discount_cents: toCents(f.discount), payment: f.split ? "prazo" : ["dinheiro", "pix", "cartao"].includes(code) ? code : "outro",
      payment_label: f.split ? f.splitMethod : f.method, plan, subscription, sale_date: f.sale_date };
    try {
      source?.edit ? await api.put(`/gestao/sales/${source.id}`, body) : await api.post("/gestao/sales", body);
      toast.success(source?.edit ? "Venda atualizada" : "Venda registrada"); onSaved(); onOpenChange(false);
    } catch (e) { toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Não foi possível salvar a venda"); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="gsale-form" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{isQuote ? (source?.id ? `Editar orçamento nº ${source.number}` : "Novo orçamento") : source?.edit ? "Editar venda" : source?.quote ? `Venda do orçamento nº ${source.number}` : "Nova venda"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2"><Label className="text-xs text-slate-400">Cliente *</Label><div className="mt-1"><ClientSearchField testId="gsale-client" strict value={clients.find((c) => c.id === f.client_id)?.name || (f.client_id && source?.client_name) || ""}
              onPick={(c) => setF({ ...f, client_id: c?.id || "" })} placeholder={clients.length ? "Digite o nome do cliente…" : "Cadastre um cliente antes"} /></div></div>
            {isQuote ? <div><Label className="text-xs text-slate-400">Válido até</Label><Input data-testid="gquote-valid" type="date" value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} className={`${fieldCls} mt-1`} /></div>
              : <div><Label className="text-xs text-slate-400">Data da venda</Label><Input data-testid="gsale-date" type="date" value={f.sale_date} onChange={(e) => setF({ ...f, sale_date: e.target.value })} className={`${fieldCls} mt-1`} /></div>}
          </div>
          <div>
            <Label className="text-xs text-slate-400">Produtos</Label>
            <div className="mt-1 space-y-2">
              {f.items.map((it, i) => <ItemRow key={i} it={it} i={i} onChange={(n) => setF({ ...f, items: f.items.map((x, j) => (j === i ? n : x)) })} onRemove={() => setF({ ...f, items: f.items.filter((_, j) => j !== i) })} />)}
              <Pick testId="gsale-add-product" value="" onChange={addProduct} items={products} placeholder={<span className="flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" /> Adicionar produto</span>} label={(p) => <span className="flex items-center gap-2"><Thumb photo={p.photo} />{p.name} · {brl(p.price_cents)}</span>} />
            </div>
          </div>
          {isQuote ? (
            <div className="grid sm:grid-cols-2 gap-3">
              <div><Label className="text-xs text-slate-400">Desconto (R$)</Label><Input data-testid="gsale-discount" inputMode="decimal" placeholder="0,00" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} className={`${fieldCls} mt-1`} /></div>
              <div><Label className="text-xs text-slate-400">Observações</Label><Input data-testid="gquote-notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Prazo de entrega, condições…" className={`${fieldCls} mt-1`} /></div>
            </div>
          ) : <PaymentSection f={f} setF={setF} subtotal={subtotal} total={total} methods={methods} onMethods={setMethods} />}
          <div className="flex justify-between items-end border-t border-white/[0.06] pt-3">
            <p className="text-xs text-slate-400">Subtotal {brl(subtotal)}</p>
            <p className="text-right"><span className="text-xs text-slate-400 block">Total</span><span data-testid="gsale-total" className="text-2xl font-extrabold tabular-nums text-emerald-300">{brl(total)}</span></p>
          </div>
        </div>
        <DialogFooter><Button data-testid="gsale-save" disabled={busy} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">{isQuote ? "Salvar orçamento" : source?.edit ? "Salvar alterações" : "Registrar venda"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
