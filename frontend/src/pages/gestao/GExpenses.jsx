import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CategoryField } from "@/components/gestao/CategoryField";
import { ProfitBySale } from "@/components/gestao/ProfitBySale";
import { GPage, Confirm, Empty, brl, fmtDate, todayISO, toCents, fieldCls } from "@/components/gestao/shared";

const METHODS = { dinheiro: "Dinheiro (sai do caixa)", pix: "Pix", cartao: "Cartão", boleto: "Boleto" };

function ExpenseForm({ open, onOpenChange, categories, onCategories, onSaved }) {
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ description: "", category: "Outros", amount: "", date: todayISO(), method: "pix" }); }, [open]);
  const save = async () => {
    if (!f.description.trim() || !toCents(f.amount)) return toast.error("Informe a descrição e o valor");
    setBusy(true);
    try { await api.post("/gestao/expenses", { ...f, amount_cents: toCents(f.amount) }); toast.success("Despesa lançada"); onSaved(); onOpenChange(false); }
    catch { toast.error("Não foi possível salvar"); } finally { setBusy(false); }
  };
  const sel = (k, opts, testId) => (
    <Select value={f[k]} onValueChange={(v) => setF({ ...f, [k]: v })}>
      <SelectTrigger data-testid={testId} className={`${fieldCls} mt-1`}><SelectValue /></SelectTrigger>
      <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100">{Object.entries(opts).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="gexp-form" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader><DialogTitle>Nova despesa</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label className="text-xs text-slate-400">Descrição *</Label><Input data-testid="gexp-description" value={f.description || ""} onChange={(e) => setF({ ...f, description: e.target.value })} className={`${fieldCls} mt-1`} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs text-slate-400">Valor (R$) *</Label><Input data-testid="gexp-amount" inputMode="decimal" placeholder="0,00" value={f.amount || ""} onChange={(e) => setF({ ...f, amount: e.target.value })} className={`${fieldCls} mt-1`} /></div>
            <div><Label className="text-xs text-slate-400">Data</Label><Input data-testid="gexp-date" type="date" value={f.date || ""} onChange={(e) => setF({ ...f, date: e.target.value })} className={`${fieldCls} mt-1`} /></div>
            <div><Label className="text-xs text-slate-400">Categoria</Label><CategoryField value={f.category} onChange={(category) => setF({ ...f, category })} categories={categories} onCategories={onCategories} /></div>
            <div><Label className="text-xs text-slate-400">Pago com</Label>{sel("method", METHODS, "gexp-method")}</div>
          </div>
        </div>
        <DialogFooter><Button data-testid="gexp-save" disabled={busy} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Lançar despesa</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const Stat = ({ label, value, tone, testId }) => (
  <div className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4"><p className="text-xs text-slate-400">{label}</p><p data-testid={testId} className={`text-lg sm:text-xl font-bold tabular-nums ${tone}`}>{value}</p></div>
);

export default function GExpenses() {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [items, setItems] = useState([]);
  const [rep, setRep] = useState(null);
  const [cats, setCats] = useState([]);
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState(null);
  const load = () => {
    api.get("/gestao/expenses", { params: { month } }).then((r) => setItems(r.data)).catch(() => toast.error("Não foi possível carregar as despesas"));
    api.get("/gestao/profit", { params: { month } }).then((r) => setRep(r.data)).catch(() => toast.error("Não foi possível calcular o lucro"));
  };
  useEffect(() => { load(); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get("/gestao/expenses/categories").then((r) => setCats(r.data)); }, []);
  const spent = items.reduce((t, e) => t + e.amount_cents, 0);
  const sold = rep?.revenue_cents || 0, cost = rep?.cost_cents || 0, net = sold - cost - spent;
  const remove = async () => { await api.delete(`/gestao/expenses/${del.id}`).catch(() => toast.error("Não foi possível excluir")); setDel(null); load(); };
  return (
    <GPage testId="gexpenses-page" title="Despesas e lucro" subtitle="Lucro real = vendas + mensalidades recebidas − custos − despesas."
      action={<Button data-testid="gexp-new" onClick={() => setOpen(true)} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1.5" /> Nova despesa</Button>}>
      <Input data-testid="gexp-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${fieldCls} w-48`} />
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Stat testId="gexp-sold" label="Vendas + mensalidades" value={brl(sold)} tone="text-slate-100" />
        <Stat testId="gexp-cost" label="Custos" value={brl(cost)} tone="text-amber-300" />
        <Stat testId="gexp-gross" label="Lucro bruto" value={brl(sold - cost)} tone={sold - cost >= 0 ? "text-emerald-300" : "text-rose-300"} />
        <Stat testId="gexp-spent" label="Despesas" value={brl(spent)} tone="text-rose-300" />
        <Stat testId="gexp-profit" label="Lucro real" value={brl(net)} tone={net >= 0 ? "text-emerald-300" : "text-rose-300"} />
      </div>
      {rep && <p data-testid="gexp-breakdown" className="mt-2 text-xs text-slate-400">Vendas {brl(rep.sales_revenue_cents || 0)} · Mensalidades recebidas {brl(rep.plan_revenue_cents || 0)} ({rep.plan_paid_count || 0} pagamentos, custo {brl(rep.plan_cost_cents || 0)}). O custo das mensalidades vem do custo do plano em Financeiro → Lucro por plano ou da ficha do cliente.</p>}
      {rep?.missing_cost > 0 && <p data-testid="gexp-missing-cost" className="mt-2 text-xs text-amber-300/90">{rep.missing_cost} venda(s) têm produto sem preço de custo; para esses itens o custo conta como R$ 0. Cadastre o custo em Produtos.</p>}
      <ProfitBySale sales={rep?.sales || []} />
      <h2 className="mt-6 mb-2 text-sm font-semibold text-slate-300">Despesas do mês</h2>
      <div className="rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {items.map((e) => (
          <div key={e.id} data-testid={`gexp-row-${e.id}`} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{e.description}</p>
              <p className="text-[11px] text-slate-500">{fmtDate(e.date)} · {e.category} · {METHODS[e.method]?.split(" (")[0]} · por {e.by_name}</p>
            </div>
            <p className="font-semibold tabular-nums text-rose-300">- {brl(e.amount_cents)}</p>
            <Button data-testid={`gexp-delete-${e.id}`} size="icon" variant="ghost" onClick={() => setDel(e)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
      </div>
      {items.length === 0 && <Empty testId="gexp-empty">Nenhuma despesa neste mês.</Empty>}
      <ExpenseForm open={open} onOpenChange={setOpen} categories={cats} onCategories={setCats} onSaved={load} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Excluir despesa?" description={`${del?.description} · ${brl(del?.amount_cents)}`} onConfirm={remove} />
    </GPage>
  );
}
