import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Ban, Send, Pencil, Trash2 } from "lucide-react";
import { sendDoc } from "@/components/gestao/sendDoc";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GPage, Confirm, Empty, Author, brl, fmtDate, todayISO, payLabel, fieldCls } from "@/components/gestao/shared";
import { SaleForm } from "@/components/gestao/SaleForm";

export default function GSales() {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [items, setItems] = useState([]);
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get("nova") === "1");
  const navigate = useNavigate();
  const [backChat] = useState(() => params.get("chat")); // opened from a chat's Gestão card: go back to that chat when done
  const [preset, setPreset] = useState(() => (params.get("cliente") ? { client_id: params.get("cliente"), items: [] } : null));
  useEffect(() => { if (params.get("nova")) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [cancel, setCancel] = useState(null);
  const [del, setDel] = useState(null);
  const openEdit = async (s) => {
    try { const r = await api.get(`/gestao/sales/${s.id}`); setPreset({ ...r.data, edit: true }); setOpen(true); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível abrir a venda"); }
  };
  const doDelete = async () => {
    try { await api.delete(`/gestao/sales/${del.id}`); toast("Venda excluída"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível excluir"); }
    setDel(null);
  };
  const load = () => api.get("/gestao/sales", { params: { month } }).then((r) => setItems(r.data));
  useEffect(() => { load(); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  const doCancel = async () => {
    try { await api.post(`/gestao/sales/${cancel.id}/cancel`); toast("Venda cancelada"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível cancelar"); }
    setCancel(null);
  };
  const total = items.filter((s) => s.status === "active").reduce((t, s) => t + s.total_cents, 0);
  return (
    <GPage testId="gsales-page" title="Vendas" subtitle={`Total do mês: ${brl(total)}`}
      action={<Button data-testid="gsale-new" onClick={() => setOpen(true)} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1.5" /> Nova venda</Button>}>
      <Input data-testid="gsale-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${fieldCls} w-48`} />
      <div className="mt-4 space-y-2">
        {items.map((s) => (
          <div key={s.id} data-testid={`gsale-row-${s.id}`} className={`rounded-xl border border-white/[0.07] bg-[#111622]/90 px-4 py-3 flex items-center gap-3 ${s.status === "cancelled" ? "opacity-50" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{s.client_name}</p>
              <p className="text-xs text-slate-400 truncate">{s.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
              <p className="text-[11px] text-slate-500">{fmtDate(s.sale_date)} · {payLabel(s)}{s.payment === "prazo" ? ` em ${s.installments}x` : s.payment === "assinatura" ? " mensal" : ""}</p>
              <Author d={s} made="Vendido" testId={`gsale-author-${s.id}`} />
            </div>
            <div className="text-right">
              <p data-testid={`gsale-total-${s.id}`} className="font-bold tabular-nums">{brl(s.total_cents)}</p>
              {s.status !== "cancelled" && <p data-testid={`gsale-profit-${s.id}`} title={s.cost_missing ? "Algum produto está sem preço de custo" : "Total menos o custo dos produtos"} className={`text-[11px] tabular-nums ${s.profit_cents >= 0 ? "text-emerald-300/90" : "text-rose-300"}`}>Lucro {brl(s.profit_cents)}{s.cost_missing ? " *" : ""}</p>}
              {s.status === "cancelled" ? <span className="inline-flex items-center gap-2.5"><p data-testid={`gsale-cancelled-${s.id}`} className="text-[10px] uppercase text-rose-300">Cancelada</p>
                  <button type="button" data-testid={`gsale-delete-${s.id}`} onClick={() => setDel(s)} className="text-[11px] text-slate-500 hover:text-rose-400 inline-flex items-center gap-1"><Trash2 className="h-3 w-3" /> Excluir</button></span>
                : <span className="inline-flex items-center gap-2.5 mt-0.5">
                  <button type="button" data-testid={`gsale-receipt-${s.id}`} onClick={() => sendDoc(`/gestao/sales/${s.id}/send-receipt`, "Recibo").then(load)} className="text-[11px] text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1"><Send className="h-3 w-3" /> {s.receipt_sent_at ? "Reenviar recibo" : "Recibo no WhatsApp"}</button>
                  <button type="button" data-testid={`gsale-cancel-${s.id}`} onClick={() => setCancel(s)} className="text-[11px] text-slate-500 hover:text-rose-400 inline-flex items-center gap-1"><Ban className="h-3 w-3" /> Cancelar</button>
                  <button type="button" data-testid={`gsale-edit-${s.id}`} onClick={() => openEdit(s)} className="text-[11px] text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"><Pencil className="h-3 w-3" /> Editar</button>
                  <button type="button" data-testid={`gsale-delete-${s.id}`} onClick={() => setDel(s)} className="text-[11px] text-slate-500 hover:text-rose-400 inline-flex items-center gap-1"><Trash2 className="h-3 w-3" /> Excluir</button></span>}
            </div>
          </div>
        ))}
      </div>
      {items.length === 0 && <Empty testId="gsale-empty">Nenhuma venda neste mês.</Empty>}
      <SaleForm open={open} source={preset} onOpenChange={(o) => { setOpen(o); if (!o) { setPreset(null); if (backChat) navigate("/", { state: { open: backChat } }); } }} onSaved={load} />
      <Confirm open={!!cancel} onOpenChange={(o) => !o && setCancel(null)} title="Cancelar venda?" confirmLabel="Cancelar venda"
        description={`Venda de ${brl(cancel?.total_cents)} para ${cancel?.client_name}. As parcelas ainda não pagas saem do Financeiro.`} onConfirm={doCancel} />
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Excluir venda?" confirmLabel="Excluir de vez"
        description={`Venda de ${brl(del?.total_cents)} para ${del?.client_name}. A venda e todas as parcelas dela (pagas ou não) saem do sistema e do Financeiro. Não dá para desfazer.`} onConfirm={doDelete} />
    </GPage>
  );
}
