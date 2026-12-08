import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GPage, SearchBox, Confirm, Empty, brl, toCents, centsInput, fieldCls } from "@/components/gestao/shared";

function ProductForm({ open, onOpenChange, product, onSaved }) {
  const [f, setF] = useState({ name: "", code: "", price: "", active: true });
  useEffect(() => { if (open) setF(product ? { ...product, price: centsInput(product.price_cents) } : { name: "", code: "", price: "", active: true }); }, [open, product]);
  const save = async () => {
    if (!f.name.trim()) return toast.error("Informe o nome do produto");
    const body = { name: f.name, code: f.code, price_cents: toCents(f.price), active: f.active };
    try {
      product ? await api.put(`/gestao/products/${product.id}`, body) : await api.post("/gestao/products", body);
      toast.success(product ? "Produto atualizado" : "Produto cadastrado"); onSaved(); onOpenChange(false);
    } catch { toast.error("Não foi possível salvar"); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="gproduct-form" className="bg-[#111622] border-white/[0.08] text-slate-100">
        <DialogHeader><DialogTitle>{product ? "Editar produto" : "Novo produto"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label className="text-xs text-slate-400">Nome *</Label><Input data-testid="gproduct-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${fieldCls} mt-1`} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs text-slate-400">Código</Label><Input data-testid="gproduct-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={`${fieldCls} mt-1`} /></div>
            <div><Label className="text-xs text-slate-400">Preço de venda (R$)</Label><Input data-testid="gproduct-price" inputMode="decimal" placeholder="0,00" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={`${fieldCls} mt-1`} /></div>
          </div>
          <label className="flex items-center justify-between rounded-lg border border-white/[0.06] px-3 py-2.5">
            <span className="text-sm">Ativo (aparece nas vendas)</span>
            <Switch data-testid="gproduct-active" checked={f.active} onCheckedChange={(active) => setF({ ...f, active })} />
          </label>
        </div>
        <DialogFooter><Button data-testid="gproduct-save" onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function GProducts() {
  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ open: false, product: null });
  const [del, setDel] = useState(null);
  const load = () => api.get("/gestao/products", { params: { q } }).then((r) => setItems(r.data));
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async () => { await api.delete(`/gestao/products/${del.id}`); toast("Produto excluído"); setDel(null); load(); };
  return (
    <GPage testId="gproducts-page" title="Produtos" subtitle="Itens e serviços que você vende."
      action={<Button data-testid="gproduct-new" onClick={() => setForm({ open: true, product: null })} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1.5" /> Novo produto</Button>}>
      <SearchBox testId="gproduct-search" value={q} onChange={setQ} placeholder="Buscar por nome ou código…" />
      <div className="mt-4 rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {items.map((p) => (
          <div key={p.id} data-testid={`gproduct-row-${p.id}`} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{p.name} {!p.active && <span className="ml-1 text-[10px] uppercase tracking-wider text-slate-500 border border-white/10 rounded px-1.5 py-0.5">inativo</span>}</p>
              {p.code && <p className="text-xs text-slate-500 font-mono">{p.code}</p>}
            </div>
            <p data-testid={`gproduct-price-${p.id}`} className="font-semibold tabular-nums text-emerald-300">{brl(p.price_cents)}</p>
            <Button data-testid={`gproduct-edit-${p.id}`} size="icon" variant="ghost" title="Editar" onClick={() => setForm({ open: true, product: p })} className="h-8 w-8 text-slate-400 hover:text-emerald-300"><Pencil className="h-3.5 w-3.5" /></Button>
            <Button data-testid={`gproduct-delete-${p.id}`} size="icon" variant="ghost" title="Excluir" onClick={() => setDel(p)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
      </div>
      {items.length === 0 && <Empty testId="gproduct-empty">Nenhum produto encontrado.</Empty>}
      <ProductForm open={form.open} product={form.product} onOpenChange={(open) => setForm({ ...form, open })} onSaved={load} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Excluir produto?" description={`"${del?.name}" será removido. As vendas já feitas continuam com o nome dele.`} onConfirm={remove} />
    </GPage>
  );
}
