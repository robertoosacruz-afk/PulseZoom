import { useEffect, useState } from "react";
import { Plus, Send, CheckCircle2, XCircle, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { GPage, Confirm, Empty, Author, brl, fmtDate, todayISO } from "@/components/gestao/shared";
import { SaleForm } from "@/components/gestao/SaleForm";
import { sendDoc } from "@/components/gestao/sendDoc";

const TABS = [["open", "Em aberto"], ["approved", "Aprovados"], ["rejected", "Recusados"], ["all", "Todos"]];
const STATUS = { open: ["Em aberto", "text-amber-300"], approved: ["Virou venda", "text-emerald-300"], rejected: ["Recusado", "text-rose-300"] };

function QuoteRow({ q, onEdit, onApprove, onReject, onDelete, onSend }) {
  const expired = q.status === "open" && q.valid_until && q.valid_until < todayISO();
  const [label, tone] = STATUS[q.status];
  return (
    <div data-testid={`gquote-row-${q.id}`} className="rounded-xl border border-white/[0.07] bg-[#111622]/90 px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium truncate"><span className="font-mono text-xs text-slate-500 mr-1.5">nº {q.number}</span>{q.client_name}</p>
          <p className="text-xs text-slate-400 truncate">{q.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
          <p className="text-[11px] text-slate-500">{fmtDate(q.created_at)}{q.valid_until ? ` · válido até ${fmtDate(q.valid_until)}` : ""}{q.sent_at ? " · enviado" : ""}</p>
          <Author d={q} made="Feito" testId={`gquote-author-${q.id}`} />
        </div>
        <div className="text-right">
          <p data-testid={`gquote-total-${q.id}`} className="font-bold tabular-nums">{brl(q.total_cents)}</p>
          <p data-testid={`gquote-status-${q.id}`} className={`text-[10px] uppercase tracking-wider ${expired ? "text-rose-300" : tone}`}>{expired ? "Vencido" : label}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {q.status === "open" && <Button data-testid={`gquote-approve-${q.id}`} size="sm" onClick={() => onApprove(q)} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Aprovar e virar venda</Button>}
        <Button data-testid={`gquote-send-${q.id}`} size="sm" variant="outline" onClick={() => onSend(q)} className="h-8 bg-transparent border-white/[0.1]"><Send className="h-3.5 w-3.5 mr-1" /> WhatsApp (PDF)</Button>
        {q.status === "open" && <>
          <Button data-testid={`gquote-edit-${q.id}`} size="icon" variant="ghost" title="Editar" onClick={() => onEdit(q)} className="h-8 w-8 text-slate-400 hover:text-emerald-300"><Pencil className="h-3.5 w-3.5" /></Button>
          <Button data-testid={`gquote-reject-${q.id}`} size="icon" variant="ghost" title="Recusado pelo cliente" onClick={() => onReject(q)} className="h-8 w-8 text-slate-400 hover:text-amber-300"><XCircle className="h-3.5 w-3.5" /></Button>
        </>}
        {q.status !== "approved" && <Button data-testid={`gquote-delete-${q.id}`} size="icon" variant="ghost" title="Excluir" onClick={() => onDelete(q)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>}
      </div>
    </div>
  );
}

export default function GQuotes() {
  const [tab, setTab] = useState("open");
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ open: false, mode: "quote", source: null });
  const [del, setDel] = useState(null);
  const load = () => api.get("/gestao/quotes", { params: { status: tab } }).then((r) => setItems(r.data)).catch(() => toast.error("Não foi possível carregar os orçamentos"));
  useEffect(() => { load(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const reject = async (q) => { await api.post(`/gestao/quotes/${q.id}/reject`); toast("Orçamento marcado como recusado"); load(); };
  const remove = async () => {
    try { await api.delete(`/gestao/quotes/${del.id}`); toast("Orçamento excluído"); load(); } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível excluir"); }
    setDel(null);
  };
  return (
    <GPage testId="gquotes-page" title="Orçamentos" subtitle="Monte, envie pelo WhatsApp e transforme em venda quando o cliente aprovar."
      action={<Button data-testid="gquote-new" onClick={() => setForm({ open: true, mode: "quote", source: null })} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1.5" /> Novo orçamento</Button>}>
      <div className="flex gap-2 flex-wrap">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" data-testid={`gquote-tab-${id}`} onClick={() => setTab(id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${tab === id ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{label}</button>
        ))}
      </div>
      <div className="mt-4 space-y-2">
        {items.map((q) => <QuoteRow key={q.id} q={q} onEdit={(x) => setForm({ open: true, mode: "quote", source: x })}
          onApprove={(x) => setForm({ open: true, mode: "sale", source: { ...x, quote: true } })} onReject={reject} onDelete={setDel}
          onSend={(x) => sendDoc(`/gestao/quotes/${x.id}/send`, "Orçamento").then(load)} />)}
      </div>
      {items.length === 0 && <Empty testId="gquote-empty">Nenhum orçamento aqui.</Empty>}
      <SaleForm open={form.open} mode={form.mode} source={form.source} onOpenChange={(open) => setForm({ ...form, open })} onSaved={load} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Excluir orçamento?" description={`Orçamento nº ${del?.number} de ${del?.client_name}.`} onConfirm={remove} />
    </GPage>
  );
}
