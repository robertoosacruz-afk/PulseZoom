import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PlanProfit } from "@/components/gestao/PlanProfit";
import { CustomReminders } from "@/components/gestao/CustomReminders";
import { DailySummarySettings } from "@/components/gestao/DailySummarySettings";
import { ReferralSettings } from "@/components/gestao/ReferralSettings";
import { DueOverview } from "@/components/gestao/DueOverview";
import { useEffect, useState } from "react";
import { CheckCircle2, BellRing } from "lucide-react";
import { sendDoc } from "@/components/gestao/sendDoc";
import { ReminderSettings } from "@/components/gestao/ReminderSettings";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GPage, Empty, brl, fmtDate, todayISO, PAYMENT_LABELS, fieldCls, methodCode } from "@/components/gestao/shared";
import { UndoPayButton } from "@/components/gestao/UndoPayButton";
import { ProofButton, ProofPicker, uploadProof } from "@/components/gestao/ProofButton";
import { SendLog } from "@/components/gestao/SendLog";
const TABS = [["resumo", "Resumo"], ["lucro", "Lucro por plano"], ["lembretes", "Lembretes automáticos"], ["contas", "Contas"], ["envios", "Envios"]];

const FILTERS = [["open", "Todas em aberto"], ["overdue", "Vencidas"], ["today", "Vencem hoje"], ["upcoming", "Próximas"], ["paid", "Pagas"]];

function PayDialog({ rec, onOpenChange, onDone }) {
  const [date, setDate] = useState(todayISO());
  const [methods, setMethods] = useState([]);
  const [method, setMethod] = useState("PIX");
  const [file, setFile] = useState(null);
  useEffect(() => {
    if (!rec) return;
    setDate(todayISO());
    setFile(null);
    api.get("/gestao/payment-methods").then((r) => {
      const list = r.data.filter((m) => !["prazo", "assinatura"].includes(methodCode(m)));
      setMethods(list.length ? list : r.data);
      setMethod(list.includes("PIX") ? "PIX" : list[0] || r.data[0]);
    });
  }, [rec]);
  const pay = async () => {
    try {
      await api.post(`/gestao/receivables/${rec.id}/pay`, { paid_date: date, method });
      if (file) await uploadProof(rec.id, file).catch(() => toast.error("Baixa feita, mas o comprovante não foi anexado. Anexe de novo em Pagas."));
      toast.success("Parcela marcada como paga"); onDone(); onOpenChange(false);
    }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível marcar"); }
  };
  return (
    <Dialog open={!!rec} onOpenChange={onOpenChange}>
      <DialogContent data-testid="gpay-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-sm">
        <DialogHeader><DialogTitle>Marcar como paga</DialogTitle></DialogHeader>
        {rec && <p className="text-sm text-slate-300">{rec.client_name} · {rec.of ? `parcela ${rec.number}/${rec.of}` : `Mensalidade ${rec.number || ""}`} · <b>{brl(rec.amount_cents)}</b></p>}
        <div><Label className="text-xs text-slate-400">Data do pagamento</Label><Input data-testid="gpay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${fieldCls} mt-1`} /></div>
        <div className="flex gap-2 flex-wrap">
          {methods.map((m) => (
            <button key={m} type="button" data-testid={`gpay-method-${m}`} onClick={() => setMethod(m)}
              className={`flex-1 min-w-[30%] rounded-lg border px-2 py-2 text-xs transition-colors ${method === m ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400"}`}>{m}</button>
          ))}
        </div>
        <ProofPicker file={file} setFile={setFile} />
        <DialogFooter><Button data-testid="gpay-confirm" onClick={pay} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Confirmar pagamento</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const Stat = ({ label, value, tone, testId }) => (
  <div className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4"><p className="text-xs text-slate-400">{label}</p><p data-testid={testId} className={`text-xl font-bold tabular-nums ${tone}`}>{value}</p></div>
);

export default function GFinance() {
  const [filter, setFilter] = useState("open");
  const [items, setItems] = useState([]);
  const [sum, setSum] = useState(null);
  const [pay, setPay] = useState(null);
  const [tab, setTab] = useState(() => localStorage.getItem("gfin-tab") || "resumo");
  const load = () => {
    api.get("/gestao/receivables", { params: { filter } }).then((r) => setItems(r.data));
    api.get("/gestao/summary").then((r) => setSum(r.data));
  };
  useEffect(load, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = todayISO();
  return (
    <GPage testId="gfinance-page" title="Financeiro" subtitle="Contas a receber das vendas a prazo.">
      <Tabs value={tab} onValueChange={(v) => { setTab(v); localStorage.setItem("gfin-tab", v); }}>
        <TabsList data-testid="gfin-tabs" className="bg-[#111622] border border-white/[0.08] h-auto flex-wrap justify-start gap-1 p-1">
          {TABS.map(([id, label]) => <TabsTrigger key={id} value={id} data-testid={`gfin-tab-${id}`} className="text-xs sm:text-sm data-[state=active]:bg-emerald-500/15 data-[state=active]:text-emerald-300">{label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="resumo" className="mt-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat testId="gfin-open-total" label={sum ? `Em aberto (${sum.open_count})` : "Em aberto"} value={sum ? brl(sum.open_cents) : "…"} tone="text-amber-300" />
        <Stat testId="gfin-received-month" label="Recebido no mês" value={sum ? brl(sum.received_month_cents) : "…"} tone="text-emerald-300" />
      </div>
      <div className="mt-3"><DueOverview /></div>
        </TabsContent>
        <TabsContent value="lucro" className="mt-4"><PlanProfit /></TabsContent>
        <TabsContent value="lembretes" className="mt-4"><ReminderSettings onRun={load} /><CustomReminders /><DailySummarySettings /><ReferralSettings /></TabsContent>
        <TabsContent value="envios" className="mt-4"><SendLog /></TabsContent>
        <TabsContent value="contas" className="mt-4">
      <div className="flex gap-2 flex-wrap">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" data-testid={`gfin-filter-${id}`} onClick={() => setFilter(id)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${filter === id ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>
            {label}{id === "overdue" && sum?.overdue_count ? ` (${sum.overdue_count})` : ""}
          </button>
        ))}
      </div>
      <div className="mt-4 space-y-2">
        {items.map((r) => (
          <div key={r.id} data-testid={`grec-row-${r.id}`} className="rounded-xl border border-white/[0.07] bg-[#111622]/90 px-4 py-3 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{r.client_name}</p>
              <p className={`text-xs ${r.status === "open" && r.due_date < t ? "text-rose-300" : "text-slate-400"}`}>
                {r.of ? `Parcela ${r.number}/${r.of}` : `Mensalidade ${r.number}`}{r.method_label ? ` · ${r.method_label}` : ""} · {r.status === "paid" ? `paga em ${fmtDate(r.paid_date)} (${r.paid_method_label || PAYMENT_LABELS[r.paid_method] || r.paid_method})${r.paid_by_name ? ` · baixa por ${r.paid_by_name}` : ""}` : `vence ${fmtDate(r.due_date)}`}
              </p>
            </div>
            <p className="font-bold tabular-nums">{brl(r.amount_cents)}</p>
            {r.status === "open" && r.due_date <= t && (
              <Button data-testid={`grec-remind-${r.id}`} size="icon" variant="ghost" title={r.reminders ? `Lembrar agora (${r.reminders} enviados)` : "Lembrar agora no WhatsApp"}
                onClick={() => sendDoc(`/gestao/receivables/${r.id}/remind`, "Lembrete").then(load)} className="h-8 w-8 text-amber-300 hover:bg-amber-400/10"><BellRing className="h-4 w-4" /></Button>
            )}
            {r.status === "open" ? (
              <Button data-testid={`grec-pay-${r.id}`} size="sm" onClick={() => setPay(r)} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 h-8"><CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Paga</Button>
            ) : <><ProofButton rec={r} onDone={load} /><UndoPayButton rec={r} onDone={load} /><CheckCircle2 className="h-5 w-5 text-emerald-400" /></>}
          </div>
        ))}
      </div>
      {items.length === 0 && <Empty testId="gfin-empty">Nada por aqui.</Empty>}
        </TabsContent>
      </Tabs>
      <PayDialog rec={pay} onOpenChange={(o) => !o && setPay(null)} onDone={load} />
    </GPage>
  );
}
