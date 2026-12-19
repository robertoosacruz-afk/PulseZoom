import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Pencil, Trash2, Phone, UserX, UserCheck, Upload, Download } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { GPage, SearchBox, Confirm, Empty, Author, brl, fmtDate, todayISO } from "@/components/gestao/shared";
import { ClientForm } from "@/components/gestao/ClientForm";
import { ClientDetail } from "@/components/gestao/ClientDetail";
import { ClientFilters, NO_FILTER } from "@/components/gestao/ClientFilters";
import { BulkChargeDialog } from "@/components/gestao/BulkChargeDialog";
import { BulkProgressBanner } from "@/components/gestao/BulkProgressBanner";

export default function GClients() {
  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ open: false, client: null });
  const [del, setDel] = useState(null);
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState(params.get("abrir"));
  const [backChat] = useState(() => params.get("chat")); // opened from a chat: closing the ficha returns to that chat
  useEffect(() => { if (params.get("abrir") || params.get("venc")) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [status, setStatus] = useState("active");
  const [cancel, setCancel] = useState(null);
  // opened from a Financeiro "Vencimentos" card: ?venc=overdue|today|tomorrow…
  const navigate = useNavigate();
  const exportCsv = async () => {
    try {
      const r = await api.get("/gestao/clients/export", { params: { q, ...flt, status: status === "all" ? "all" : status }, responseType: "blob" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(r.data); a.download = `clientes-${new Date().toISOString().slice(0, 10)}.xlsx`; a.click();
      toast.success("Planilha de clientes baixada");
    } catch { toast.error("Não foi possível exportar"); }
  };
  const [flt, setFlt] = useState(() => ({ ...NO_FILTER, due: params.get("venc") || "" }));
  const [bulk, setBulk] = useState(false);
  const [promo, setPromo] = useState(false);
  const [bulkTick, setBulkTick] = useState(0);
  const load = () => api.get("/gestao/clients", { params: { q, status, ...flt } }).then((r) => setItems(r.data)).catch(() => toast.error("Não foi possível carregar os clientes"));
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q, status, flt]); // eslint-disable-line react-hooks/exhaustive-deps
  const doCancel = async () => {
    try { await api.post(`/gestao/clients/${cancel.id}/cancel`); toast("Cadastro cancelado. Ele fica em \"Cancelados\" e sai da contagem."); load(); }
    catch { toast.error("Não foi possível cancelar"); }
    setCancel(null);
  };
  const reactivate = async (c) => {
    try { await api.post(`/gestao/clients/${c.id}/reactivate`); toast.success("Cadastro reativado"); load(); } catch { toast.error("Não foi possível reativar"); }
  };
  const remove = async () => {
    try { await api.delete(`/gestao/clients/${del.id}`); toast("Cliente excluído"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível excluir"); }
    setDel(null);
  };
  return (
    <GPage testId="gclients-page" title="Clientes" subtitle="Base de clientes da Gestão (separada do atendimento)."
      action={<div className="flex gap-2 flex-wrap">
        <Button data-testid="gclient-import" variant="outline" onClick={() => navigate("/gestao/importar")} className="bg-transparent border-white/[0.1]"><Upload className="h-4 w-4 mr-1.5" /> Importar</Button>
        <Button data-testid="gclient-export" variant="outline" onClick={exportCsv} className="bg-transparent border-white/[0.1]"><Download className="h-4 w-4 mr-1.5" /> Exportar</Button>
        <Button data-testid="gclient-new" onClick={() => setForm({ open: true, client: null })} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1.5" /> Novo cliente</Button>
      </div>}>
      <div className="flex gap-2 mb-3">
        {[["active", "Ativos"], ["cancelled", "Cancelados"]].map(([id, label]) => (
          <button key={id} type="button" data-testid={`gclient-tab-${id}`} onClick={() => setStatus(id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${status === id ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{label}</button>
        ))}
      </div>
      <SearchBox testId="gclient-search" value={q} onChange={setQ} placeholder="Buscar por nome, telefone ou CPF/CNPJ…" />
      <ClientFilters value={flt} onChange={setFlt} count={items.length} q={q} status={status} refresh={items} onCharge={() => setBulk(true)} onPromo={() => setPromo(true)} />
      <BulkChargeDialog promo open={promo} onOpenChange={(v) => { setPromo(v); setBulkTick((n) => n + 1); }} filters={{ q, status, ...flt }} />
      <BulkChargeDialog open={bulk} onOpenChange={(v) => { setBulk(v); setBulkTick((n) => n + 1); }} filters={{ q, status, ...flt }} />
      <BulkProgressBanner refresh={bulkTick} />
      <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((c) => (
          <div key={c.id} data-testid={`gclient-card-${c.id}`} className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4 hover:border-white/[0.14] transition-colors">
            <button type="button" data-testid={`gclient-open-${c.id}`} onClick={() => setView(c.id)} className="text-left w-full">
              <p className="font-semibold truncate">{c.name}{c.status === "cancelled" && <span data-testid={`gclient-cancelled-${c.id}`} className="ml-2 text-[10px] uppercase tracking-wider text-rose-300 border border-rose-400/30 rounded px-1.5 py-0.5">cancelado</span>}</p>
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">{c.phone && <><Phone className="h-3 w-3" />{c.phone}</>}{c.document && <span className="text-slate-500">· {c.document}</span>}</p>
              {(c.plan?.plan || c.plan?.server) && <p data-testid={`gclient-plan-line-${c.id}`} className="text-[11px] text-slate-400 mt-0.5 truncate">{[c.plan.plan, c.plan.server, c.plan.value_cents != null && brl(c.plan.value_cents)].filter(Boolean).join(" · ")}{c.plan.due_date && <span className={c.plan.due_date < todayISO() ? "text-rose-300" : "text-emerald-300/90"}> · vence {fmtDate(c.plan.due_date)}</span>}</p>}
              {c.address?.city && <p className="text-[11px] text-slate-500 mt-0.5">{c.address.city}{c.address.state ? `/${c.address.state}` : ""}</p>}
              {(c.info?.client_type || c.info?.has_cell_point) && <p className="mt-1.5 flex flex-wrap gap-1">
                {c.info.client_type && <span data-testid={`gclient-type-chip-${c.id}`} className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">{c.info.client_type}</span>}
                {c.info.has_cell_point && <span data-testid={`gclient-cell-chip-${c.id}`} className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-200">Ponto celular</span>}
              </p>}
              <Author d={c} testId={`gclient-author-${c.id}`} className="mt-1" />
            </button>
            <div className="flex justify-end gap-1 mt-2">
              <Button data-testid={`gclient-edit-${c.id}`} size="icon" variant="ghost" title="Editar" onClick={() => setForm({ open: true, client: c })} className="h-8 w-8 text-slate-400 hover:text-emerald-300"><Pencil className="h-3.5 w-3.5" /></Button>
              {c.status === "cancelled"
                ? <Button data-testid={`gclient-reactivate-${c.id}`} size="icon" variant="ghost" title="Reativar cadastro" onClick={() => reactivate(c)} className="h-8 w-8 text-slate-400 hover:text-emerald-300"><UserCheck className="h-3.5 w-3.5" /></Button>
                : <Button data-testid={`gclient-cancel-${c.id}`} size="icon" variant="ghost" title="Cancelar cadastro (sem excluir)" onClick={() => setCancel(c)} className="h-8 w-8 text-slate-400 hover:text-amber-300"><UserX className="h-3.5 w-3.5" /></Button>}
              <Button data-testid={`gclient-delete-${c.id}`} size="icon" variant="ghost" title="Excluir" onClick={() => setDel(c)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        ))}
      </div>
      {items.length === 0 && <Empty testId="gclient-empty">{status === "cancelled" ? "Nenhum cadastro cancelado." : "Nenhum cliente encontrado."}</Empty>}
      <ClientForm open={form.open} client={form.client} onOpenChange={(open) => setForm({ ...form, open })} onSaved={load} />
      <ClientDetail clientId={view} onOpenChange={(o) => { if (o) return; setView(null); if (backChat) navigate("/", { state: { open: backChat } }); }} />
      <Confirm open={!!cancel} onOpenChange={(o) => !o && setCancel(null)} title="Cancelar cadastro?" confirmLabel="Cancelar cadastro"
        description={`"${cancel?.name}" sai da contagem e da lista de vendas, mas o histórico continua guardado. Você pode reativar quando quiser.`} onConfirm={doCancel} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Excluir cliente?" description={`"${del?.name}" será apagado de vez da Gestão. Se quiser só tirar da contagem, use "Cancelar cadastro".`} onConfirm={remove} />
    </GPage>
  );
}
