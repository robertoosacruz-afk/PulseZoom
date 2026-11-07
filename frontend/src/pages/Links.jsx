import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Plus, Globe, Pencil, Trash2, Link2 } from "lucide-react";
import { toast } from "sonner";
import { LinkFormDialog } from "@/components/LinkFormDialog";
import { LinkViewer, hostOf } from "@/components/LinkViewer";

function LinkItem({ l, active, onOpen, onEdit, onDelete }) {
  return (
    <div data-testid={`link-item-${l.id}`}
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-colors ${active ? "bg-emerald-500/10 border border-emerald-500/30" : "border border-transparent hover:bg-white/[0.04]"}`}
      onClick={() => onOpen(l)}>
      <img src={`https://www.google.com/s2/favicons?domain=${hostOf(l.url)}&sz=64`} alt="" className="h-7 w-7 rounded bg-white/5 p-1 shrink-0"
        onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
      <div className="min-w-0 flex-1">
        <p data-testid={`link-name-${l.id}`} className="text-sm font-medium truncate">{l.name}</p>
        <p className="text-[11px] text-slate-500 truncate">{hostOf(l.url)}</p>
      </div>
      <div className="flex gap-0.5 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
        <Button data-testid={`link-edit-${l.id}`} size="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); onEdit(l); }} className="h-7 w-7 text-slate-400"><Pencil className="h-3.5 w-3.5" /></Button>
        <Button data-testid={`link-delete-${l.id}`} size="icon" variant="ghost" onClick={(e) => { e.stopPropagation(); onDelete(l); }} className="h-7 w-7 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
    </div>
  );
}

export default function Links() {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(null);
  const load = async () => setItems((await api.get("/links")).data);
  useEffect(() => { load(); }, []);

  const remove = async (l) => {
    if (!window.confirm(`Excluir o link ${l.name}?`)) return;
    await api.delete(`/links/${l.id}`);
    toast("Link excluído");
    if (open?.id === l.id) setOpen(null);
    load();
  };
  const saved = (l) => { load(); if (open?.id === l.id) setOpen(l); };

  return (
    <div className="h-full flex">
      <aside className={`${open ? "hidden md:flex" : "flex"} w-full md:w-80 shrink-0 flex-col border-r border-white/[0.06] bg-[#0A0D14]`}>
        <div className="p-4 border-b border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold">Atalhos da equipe</p>
              <h1 className="text-xl font-extrabold tracking-tight">Links úteis</h1>
            </div>
            <Button data-testid="new-link-btn" size="sm" onClick={() => setEditing({})} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              <Plus className="h-4 w-4 mr-1" /> Novo
            </Button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
          {items.length === 0 && (
            <div data-testid="links-empty" className="p-6 text-center text-xs text-slate-500">
              <Link2 className="h-6 w-6 mx-auto mb-2 text-slate-600" /> Nenhum link salvo. Clique em "Novo" para adicionar.
            </div>
          )}
          {items.map((l) => <LinkItem key={l.id} l={l} active={open?.id === l.id} onOpen={setOpen} onEdit={setEditing} onDelete={remove} />)}
        </div>
      </aside>
      {open ? <LinkViewer key={open.id} link={open} onBack={() => setOpen(null)} /> : (
        <div className="hidden md:grid flex-1 place-items-center text-center p-8">
          <div>
            <Globe className="h-10 w-10 text-slate-700 mx-auto" />
            <p className="mt-3 text-sm text-slate-400">Escolha um link para abrir aqui dentro do sistema.</p>
          </div>
        </div>
      )}
      <LinkFormDialog link={editing} onClose={() => setEditing(null)} onSaved={saved} />
    </div>
  );
}
