import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Phone } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { GPage, SearchBox, Confirm, Empty } from "@/components/gestao/shared";
import { ClientForm } from "@/components/gestao/ClientForm";
import { ClientDetail } from "@/components/gestao/ClientDetail";

export default function GClients() {
  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ open: false, client: null });
  const [del, setDel] = useState(null);
  const [view, setView] = useState(null);
  const load = () => api.get("/gestao/clients", { params: { q } }).then((r) => setItems(r.data));
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async () => {
    try { await api.delete(`/gestao/clients/${del.id}`); toast("Cliente excluído"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível excluir"); }
    setDel(null);
  };
  return (
    <GPage testId="gclients-page" title="Clientes" subtitle="Base de clientes da Gestão (separada do atendimento)."
      action={<Button data-testid="gclient-new" onClick={() => setForm({ open: true, client: null })} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1.5" /> Novo cliente</Button>}>
      <SearchBox testId="gclient-search" value={q} onChange={setQ} placeholder="Buscar por nome, telefone ou CPF/CNPJ…" />
      <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((c) => (
          <div key={c.id} data-testid={`gclient-card-${c.id}`} className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4 hover:border-white/[0.14] transition-colors">
            <button type="button" data-testid={`gclient-open-${c.id}`} onClick={() => setView(c.id)} className="text-left w-full">
              <p className="font-semibold truncate">{c.name}</p>
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">{c.phone && <><Phone className="h-3 w-3" />{c.phone}</>}{c.document && <span className="text-slate-500">· {c.document}</span>}</p>
              {c.address?.city && <p className="text-[11px] text-slate-500 mt-0.5">{c.address.city}{c.address.state ? `/${c.address.state}` : ""}</p>}
            </button>
            <div className="flex justify-end gap-1 mt-2">
              <Button data-testid={`gclient-edit-${c.id}`} size="icon" variant="ghost" title="Editar" onClick={() => setForm({ open: true, client: c })} className="h-8 w-8 text-slate-400 hover:text-emerald-300"><Pencil className="h-3.5 w-3.5" /></Button>
              <Button data-testid={`gclient-delete-${c.id}`} size="icon" variant="ghost" title="Excluir" onClick={() => setDel(c)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        ))}
      </div>
      {items.length === 0 && <Empty testId="gclient-empty">Nenhum cliente encontrado.</Empty>}
      <ClientForm open={form.open} client={form.client} onOpenChange={(open) => setForm({ ...form, open })} onSaved={load} />
      <ClientDetail clientId={view} onOpenChange={(o) => !o && setView(null)} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Excluir cliente?" description={`"${del?.name}" será removido da Gestão.`} onConfirm={remove} />
    </GPage>
  );
}
