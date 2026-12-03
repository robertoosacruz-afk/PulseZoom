import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Upload, Trash2, ChevronLeft, ChevronRight, BookUser, MessageCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ContactFormDialog, CLIENT_TYPES, typeTone } from "@/components/ContactFormDialog";

const TONE = { cyan: "border-cyan-500/40 text-cyan-300", fuchsia: "border-fuchsia-500/40 text-fuchsia-300", amber: "border-amber-500/40 text-amber-300" };
import { ImportContactsDialog } from "@/components/ImportContactsDialog";
import { WhatsAppImportStatus } from "@/components/WhatsAppImportStatus";

const LIMIT = 50;

export default function Contacts() {
  const [data, setData] = useState({ items: [], total: 0 });
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // null closed, {} new, contact edit
  const [importOpen, setImportOpen] = useState(false);
  const [calling, setCalling] = useState(null);
  const navigate = useNavigate();
  const chat = async (c) => {
    setCalling(c.id);
    try {
      const r = await api.post("/conversations/start", { name: c.name, phone: c.phone });
      navigate("/", { state: { open: r.data.id } });
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível abrir o chat"); setCalling(null); }
  };
  const [waKick, setWaKick] = useState(0);

  const load = async () => {
    const r = await api.get("/contacts", { params: { search, client_type: type === "__review" ? "" : type, review: type === "__review", page, limit: LIMIT } });
    setData(r.data);
  };
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); /* eslint-disable-next-line */ }, [search, type, page]);

  const remove = async (c) => {
    if (!window.confirm(`Excluir o cadastro de ${c.name}?`)) return;
    await api.delete(`/contacts/${c.id}`);
    toast("Cadastro excluído");
    load();
  };
  const pages = Math.max(1, Math.ceil(data.total / LIMIT));

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-10 py-10">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Cadastro</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Clientes</h1>
            <p className="text-sm text-slate-400 mt-2"><span data-testid="contacts-total">{data.total}</span> clientes cadastrados</p>
          </div>
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <Button data-testid="open-import-btn" variant="outline" onClick={() => setImportOpen(true)} className="bg-transparent border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200">
              <Upload className="h-4 w-4 mr-2" /> Importar agenda
            </Button>
            <Button data-testid="new-contact-btn" onClick={() => setEditing({})} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              <Plus className="h-4 w-4 mr-2" /> Novo cliente
            </Button>
          </div>
        </div>

        <WhatsAppImportStatus kick={waKick} onFinished={load} />

        <div className="mt-6 flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input data-testid="contacts-search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Buscar por nome, telefone, MAC ou key…" className="pl-9 bg-[#111622] border-white/[0.08]" />
          </div>
          {(data.review_total > 0 || type === "__review") && (
            <button data-testid="filter-review" onClick={() => { setType(type === "__review" ? "" : "__review"); setPage(1); }}
              className={`text-xs px-3 py-2 rounded-lg border ${type === "__review" ? "border-amber-400/50 bg-amber-400/15 text-amber-200" : "border-amber-400/30 text-amber-300 hover:bg-amber-400/10"}`}>
              Completar cadastro ({data.review_total})
            </button>
          )}
          {[["", "Todos"], ...CLIENT_TYPES.map((t) => [t, t])].map(([v, l]) => (
            <button key={l} data-testid={`filter-type-${l.replace(/\W+/g, "-")}`} onClick={() => { setType(v); setPage(1); }}
              className={`text-xs px-3 py-2 rounded-lg border ${type === v ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{l}</button>
          ))}
        </div>

        <div className="mt-4 bg-[#111622]/90 border border-white/[0.08] rounded-2xl overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-white/[0.06]">
              <tr>{["Nome", "Telefone", "Dispositivo", "Aplicativo", "MAC", "Tipo", "Pontos", "Ponto celular", ""].map((h) => <th key={h} className="text-left font-medium px-4 py-3">{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id} data-testid={`contact-row-${c.id}`} onClick={() => setEditing(c)} className="border-b border-white/[0.04] hover:bg-white/[0.03] cursor-pointer">
                  <td className="px-4 py-3 font-medium">
                    {c.name}
                    {c.needs_review && <span data-testid={`contact-review-${c.id}`} className="ml-2 align-middle whitespace-nowrap text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30">Completar cadastro</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{c.phone}</td>
                  <td className="px-4 py-3 text-slate-400">{c.device || "—"}</td>
                  <td className="px-4 py-3 text-slate-400">{c.app || "—"}</td>
                  <td className="px-4 py-3 text-slate-400 font-mono text-xs">{c.mac || "—"}</td>
                  <td className="px-4 py-3">{c.client_type ? <Badge variant="outline" className={`whitespace-nowrap ${TONE[typeTone(c.client_type)]}`}>{c.client_type}</Badge> : <span className="text-slate-600">—</span>}</td>
                  <td data-testid={`contact-points-${c.id}`} className="px-4 py-3 text-slate-300 tabular-nums">{c.points ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-300">{c.has_cell_point === null || c.has_cell_point === undefined ? "—" : c.has_cell_point ? "Sim" : "Não"}</td>
                  <td className="px-2 py-3 text-right whitespace-nowrap">
                    <button data-testid={`contact-chat-${c.id}`} title="Chamar no chat" disabled={calling === c.id} onClick={(e) => { e.stopPropagation(); chat(c); }}
                      className="p-1.5 rounded-md text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 mr-1 inline-flex items-center gap-1 text-xs">
                      {calling === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}<span className="hidden xl:inline">Chamar</span>
                    </button>
                    <button data-testid={`contact-delete-${c.id}`} onClick={(e) => { e.stopPropagation(); remove(c); }} className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.items.length === 0 && (
            <div className="py-14 text-center text-slate-500 text-sm flex flex-col items-center gap-3">
              <BookUser className="h-8 w-8 text-slate-700" /> Nenhum cliente encontrado. Importe sua agenda para começar.
            </div>
          )}
        </div>

        {pages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2 text-xs text-slate-400">
            <Button data-testid="contacts-prev" size="icon" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            Página {page} de {pages}
            <Button data-testid="contacts-next" size="icon" variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </div>

      <ContactFormDialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)} contact={editing?.id ? editing : null} onSaved={load} />
      <ImportContactsDialog open={importOpen} onOpenChange={setImportOpen} onDone={load} onWhatsAppStarted={() => setWaKick((k) => k + 1)} />
    </div>
  );
}
