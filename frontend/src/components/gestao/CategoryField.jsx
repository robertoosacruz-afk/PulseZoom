import { useState } from "react";
import { Plus, Check, X, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fieldCls } from "@/components/gestao/shared";
import { ListManager } from "@/components/gestao/ListManager";

const NEW = "__new";
const MANAGE = "__manage";

// Expense category picker that also lets the team create, rename and remove any category.
export function CategoryField({ value, onChange, categories, onCategories }) {
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const r = await api.post("/gestao/expenses/categories", { name });
      onCategories(r.data);
      onChange(r.data.find((c) => c.toLowerCase() === name.trim().replace(/\s+/g, " ").toLowerCase()) || name.trim());
      toast.success("Categoria criada");
      setCreating(false); setName("");
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível criar"); } finally { setBusy(false); }
  };
  const updated = (items, old, next) => {
    onCategories(items);
    if (old && value === old) onChange(next);
    else if (!items.includes(value)) onChange(items[items.length - 1]);
  };
  if (creating) {
    return (
      <div className="flex gap-1.5 mt-1">
        <Input data-testid="gexp-category-new-name" autoFocus value={name} maxLength={40} placeholder="Nova categoria" onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); create(); } if (e.key === "Escape") setCreating(false); }} className={`${fieldCls} h-10`} />
        <button type="button" data-testid="gexp-category-new-save" disabled={busy || !name.trim()} onClick={create} title="Criar"
          className="h-10 w-10 shrink-0 grid place-items-center rounded-md bg-emerald-500 text-emerald-950 disabled:opacity-50"><Check className="h-4 w-4" /></button>
        <button type="button" data-testid="gexp-category-new-cancel" onClick={() => { setCreating(false); setName(""); }} title="Voltar"
          className="h-10 w-10 shrink-0 grid place-items-center rounded-md border border-white/[0.1] text-slate-400"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <>
      <Select value={value} onValueChange={(v) => (v === NEW ? setCreating(true) : v === MANAGE ? setManaging(true) : onChange(v))}>
        <SelectTrigger data-testid="gexp-category" className={`${fieldCls} mt-1`}><SelectValue /></SelectTrigger>
        <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
          {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          <SelectSeparator className="bg-white/[0.08]" />
          <SelectItem value={NEW} data-testid="gexp-category-new" className="text-emerald-300"><span className="flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" /> Criar nova categoria</span></SelectItem>
          <SelectItem value={MANAGE} data-testid="gexp-category-manage" className="text-slate-300"><span className="flex items-center gap-1.5"><Settings2 className="h-3.5 w-3.5" /> Editar categorias</span></SelectItem>
        </SelectContent>
      </Select>
      <ListManager open={managing} onOpenChange={setManaging} title="Categorias de despesa" endpoint="/gestao/expenses/categories" testId="gexp-cat-manager"
        hint="Ao renomear, as despesas já lançadas passam a usar o novo nome." items={categories} onItems={updated} />
    </>
  );
}
