import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Server, Pencil, Trash2, Copy, Search } from "lucide-react";
import { toast } from "sonner";
import { ServerFormDialog, SERVER_FIELDS } from "@/components/ServerFormDialog";

const copy = async (label, value) => {
  try { await navigator.clipboard.writeText(value); toast.success(`${label} copiado`); }
  catch { toast.error("Não foi possível copiar"); }
};

function ServerCard({ s, onEdit, onDelete }) {
  return (
    <div data-testid={`server-card-${s.id}`} className="min-w-0 bg-[#111622]/90 border border-white/[0.08] rounded-xl p-5 hover:border-emerald-500/30 transition-colors">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 grid place-items-center shrink-0"><Server className="h-4 w-4 text-emerald-400" /></div>
          <p data-testid={`server-name-${s.id}`} className="font-bold truncate">{s.name}</p>
        </div>
        <div className="flex gap-1">
          <Button data-testid={`server-edit-${s.id}`} size="icon" variant="ghost" onClick={() => onEdit(s)} className="h-8 w-8 text-slate-400"><Pencil className="h-4 w-4" /></Button>
          <Button data-testid={`server-delete-${s.id}`} size="icon" variant="ghost" onClick={() => onDelete(s)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <dl className="mt-4 space-y-2">
        {SERVER_FIELDS.filter((f) => f.key !== "name").map((f) => (
          <div key={f.key} className="flex items-center gap-2 text-sm">
            <dt className="w-24 shrink-0 text-[11px] uppercase tracking-wider text-slate-500">{f.label}</dt>
            <dd data-testid={`server-${f.key}-${s.id}`} className="flex-1 min-w-0 truncate font-mono text-xs text-slate-200">{s[f.key] || <span className="text-slate-600">—</span>}</dd>
            {s[f.key] && (
              <button data-testid={`server-copy-${f.key}-${s.id}`} onClick={() => copy(f.label, s[f.key])} title="Copiar"
                className="p-1 rounded text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10"><Copy className="h-3.5 w-3.5" /></button>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function Servers() {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);
  const load = async () => setItems((await api.get("/servers")).data);
  useEffect(() => { load(); }, []);

  const remove = async (s) => {
    if (!window.confirm(`Excluir o servidor ${s.name}?`)) return;
    await api.delete(`/servers/${s.id}`);
    toast("Servidor excluído");
    load();
  };
  const shown = items.filter((s) => s.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-10 py-10">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Infraestrutura</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Servidores</h1>
            <p className="text-sm text-slate-400 mt-2"><span data-testid="servers-total">{items.length}</span> servidores cadastrados</p>
          </div>
          <Button data-testid="new-server-btn" onClick={() => setEditing({})} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            <Plus className="h-4 w-4 mr-2" /> Novo servidor
          </Button>
        </div>
        <div className="relative mt-6 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input data-testid="servers-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar servidor…" className="pl-9 bg-[#111622] border-white/[0.08]" />
        </div>
        {shown.length === 0 ? (
          <div data-testid="servers-empty" className="mt-10 p-10 text-center text-slate-500 text-sm border border-dashed border-white/[0.08] rounded-xl">
            Nenhum servidor cadastrado. Clique em "Novo servidor" para começar.
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((s) => <ServerCard key={s.id} s={s} onEdit={setEditing} onDelete={remove} />)}
          </div>
        )}
      </div>
      <ServerFormDialog server={editing} onClose={() => setEditing(null)} onSaved={load} />
    </div>
  );
}
