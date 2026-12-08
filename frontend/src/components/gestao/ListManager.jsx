import { useState } from "react";
import { Pencil, Trash2, Check, X, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldCls } from "@/components/gestao/shared";

const err = (e) => toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Não foi possível salvar");

function Row({ name, i, testId, onRename, onRemove }) {
  const [edit, setEdit] = useState(null);
  if (edit !== null) {
    return (
      <div className="flex gap-1.5 py-1.5">
        <Input data-testid={`${testId}-rename-input-${i}`} autoFocus value={edit} maxLength={40} onChange={(e) => setEdit(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") onRename(name, edit).then(() => setEdit(null)); if (e.key === "Escape") setEdit(null); }} className={`${fieldCls} h-9`} />
        <button type="button" data-testid={`${testId}-rename-save-${i}`} onClick={() => onRename(name, edit).then(() => setEdit(null))} className="h-9 w-9 shrink-0 grid place-items-center rounded-md bg-emerald-500 text-emerald-950"><Check className="h-4 w-4" /></button>
        <button type="button" onClick={() => setEdit(null)} className="h-9 w-9 shrink-0 grid place-items-center rounded-md border border-white/[0.1] text-slate-400"><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <div data-testid={`${testId}-item-${i}`} className="flex items-center gap-2 py-2">
      <p className="flex-1 text-sm truncate">{name}</p>
      <button type="button" data-testid={`${testId}-rename-${i}`} title="Editar" onClick={() => setEdit(name)} className="h-8 w-8 grid place-items-center text-slate-400 hover:text-emerald-300"><Pencil className="h-3.5 w-3.5" /></button>
      <button type="button" data-testid={`${testId}-remove-${i}`} title="Remover" onClick={() => onRemove(name)} className="h-8 w-8 grid place-items-center text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
    </div>
  );
}

// Edits a named list kept by the server (expense categories, payment methods): add, rename, remove.
export function ListManager({ open, onOpenChange, title, endpoint, items, onItems, hint, testId }) {
  const [name, setName] = useState("");
  const add = async () => {
    if (!name.trim()) return;
    try { onItems((await api.post(endpoint, { name })).data); setName(""); toast.success("Adicionado"); } catch (e) { err(e); }
  };
  const rename = async (old, next) => {
    if (!next.trim() || next === old) return;
    try { onItems((await api.put(endpoint, { old, new: next })).data, old, next.trim()); toast.success("Nome alterado"); } catch (e) { err(e); throw e; }
  };
  const remove = async (n) => {
    try { onItems((await api.delete(`${endpoint}/${encodeURIComponent(n)}`)).data); toast("Removido da lista"); } catch (e) { err(e); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid={testId} className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-sm max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        {hint && <p className="text-[11px] text-slate-500 -mt-2">{hint}</p>}
        <div className="divide-y divide-white/[0.05]">
          {items.map((n, i) => <Row key={n} name={n} i={i} testId={testId} onRename={rename} onRemove={remove} />)}
        </div>
        <div className="flex gap-1.5">
          <Input data-testid={`${testId}-new`} value={name} maxLength={40} placeholder="Novo nome" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} className={`${fieldCls} h-9`} />
          <button type="button" data-testid={`${testId}-add`} onClick={add} disabled={!name.trim()} className="h-9 px-3 shrink-0 rounded-md bg-emerald-500 text-emerald-950 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"><Plus className="h-3.5 w-3.5" /> Criar</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
