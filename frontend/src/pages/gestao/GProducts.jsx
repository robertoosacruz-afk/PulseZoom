import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, ImagePlus, Package, X, Loader2 } from "lucide-react";
import { useRef } from "react";
import { API } from "@/lib/api";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GPage, SearchBox, Confirm, Empty, Author, brl, toCents, centsInput, fieldCls } from "@/components/gestao/shared";

const photoUrl = (p) => (p?.file_id ? `${API}/media/${p.file_id}` : null);

export const ProductThumb = ({ p, size = "h-11 w-11" }) => (
  <div className={`${size} shrink-0 rounded-lg overflow-hidden bg-white/[0.04] grid place-items-center`}>
    {p.photo ? <img src={photoUrl(p.photo)} alt={p.name} loading="lazy" className="h-full w-full object-cover" /> : <Package className="h-4 w-4 text-slate-600" />}
  </div>
);

function PhotoField({ value, onChange }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setBusy(true);
    const form = new FormData(); form.append("file", file);
    try { onChange((await api.post("/gestao/products/photo", form)).data); } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível enviar a foto"); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-3">
      <input ref={ref} type="file" accept="image/*" className="hidden" data-testid="gproduct-photo-input" onChange={pick} />
      <button type="button" data-testid="gproduct-photo-btn" onClick={() => ref.current?.click()}
        className="h-20 w-20 rounded-xl border border-dashed border-white/[0.15] overflow-hidden grid place-items-center text-slate-400 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : value ? <img src={photoUrl(value)} alt="Foto do produto" className="h-full w-full object-cover" /> : <ImagePlus className="h-5 w-5" />}
      </button>
      <div className="text-xs text-slate-400">
        <p>{value ? "Toque na foto para trocar" : "Foto do produto (opcional)"}</p>
        {value && <button type="button" data-testid="gproduct-photo-remove" onClick={() => onChange(null)} className="mt-1 inline-flex items-center gap-1 text-rose-300 hover:text-rose-200"><X className="h-3 w-3" /> Remover foto</button>}
      </div>
    </div>
  );
}

function ProductForm({ open, onOpenChange, product, onSaved }) {
  const [f, setF] = useState({ name: "", code: "", price: "", cost: "", active: true, photo: null });
  useEffect(() => {
    if (open) setF(product ? { ...product, photo: product.photo || null, price: centsInput(product.price_cents), cost: product.cost_cents == null ? "" : centsInput(product.cost_cents) }
      : { name: "", code: "", price: "", cost: "", active: true, photo: null });
  }, [open, product]);
  const price = toCents(f.price), cost = f.cost === "" ? null : toCents(f.cost);
  const save = async () => {
    if (!f.name.trim()) return toast.error("Informe o nome do produto");
    const body = { name: f.name, code: f.code, price_cents: price, cost_cents: cost, active: f.active, photo_file_id: f.photo?.file_id || null };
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
          <PhotoField value={f.photo} onChange={(photo) => setF({ ...f, photo })} />
          <div><Label className="text-xs text-slate-400">Nome *</Label><Input data-testid="gproduct-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${fieldCls} mt-1`} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs text-slate-400">Código</Label><Input data-testid="gproduct-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={`${fieldCls} mt-1`} /></div>
            <div><Label className="text-xs text-slate-400">Preço de venda (R$)</Label><Input data-testid="gproduct-price" inputMode="decimal" placeholder="0,00" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={`${fieldCls} mt-1`} /></div>
            <div><Label className="text-xs text-slate-400">Preço de custo (R$)</Label><Input data-testid="gproduct-cost" inputMode="decimal" placeholder="0,00" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} className={`${fieldCls} mt-1`} /></div>
            {cost !== null && price > 0 && <p data-testid="gproduct-margin" className={`self-end pb-2 text-xs ${price - cost >= 0 ? "text-emerald-300" : "text-rose-300"}`}>Lucro {brl(price - cost)} ({(((price - cost) / price) * 100).toFixed(1).replace(".", ",")}%)</p>}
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
            <ProductThumb p={p} />
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{p.name} {!p.active && <span className="ml-1 text-[10px] uppercase tracking-wider text-slate-500 border border-white/10 rounded px-1.5 py-0.5">inativo</span>}</p>
              {p.code && <p className="text-xs text-slate-500 font-mono">{p.code}</p>}
              <Author d={p} testId={`gproduct-author-${p.id}`} />
            </div>
            <div className="text-right">
              <p data-testid={`gproduct-price-${p.id}`} className="font-semibold tabular-nums text-emerald-300">{brl(p.price_cents)}</p>
              {p.cost_cents != null && <p data-testid={`gproduct-cost-${p.id}`} className="text-[11px] text-slate-500 tabular-nums">custo {brl(p.cost_cents)}</p>}
            </div>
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
