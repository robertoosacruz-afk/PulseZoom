import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { CalendarClock, CalendarCheck2, CalendarX2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChatMuteControl } from "@/components/ChatMuteControl";

const STYLES = {
  on_time: { cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40", label: "Em dia", Icon: CalendarCheck2 },
  late: { cls: "bg-rose-500/15 text-rose-300 border-rose-500/40", label: "Atrasado", Icon: CalendarX2 },
  rescheduled: { cls: "bg-yellow-400/15 text-yellow-300 border-yellow-400/40", label: "Reagendado", Icon: CalendarClock },
};
const fmt = (d) => (d ? dayjs(d).format("DD/MM/YYYY") : "—");

// Coloured due-date pill: green on time, red late, yellow rescheduled.
export const DueDateBadge = ({ billing, testId, compact }) => {
  if (!billing) return null;
  const s = STYLES[billing.status];
  return (
    <span data-testid={testId} data-status={billing.status} title={`${s.label} · vencimento original ${fmt(billing.due_date)}`}
      className={`inline-flex items-center gap-1 rounded border font-medium ${compact ? "text-[10px] px-1.5 h-4" : "text-xs px-2 h-7"} ${s.cls}`}>
      <s.Icon className={compact ? "h-2.5 w-2.5" : "h-3.5 w-3.5"} />
      {compact ? dayjs(billing.shown_date).format("DD/MM") : `${s.label} · ${fmt(billing.shown_date)}`}
    </span>
  );
};

const Row = ({ label, value, testId }) => (
  <div className="flex justify-between text-xs"><span className="text-slate-400">{label}</span><span data-testid={testId} className="text-slate-200 font-medium">{value}</span></div>
);

const DateAction = ({ testId, label, value, onChange, onSave, busy, disabled }) => (
  <div className="space-y-1.5">
    <p className="text-[11px] uppercase tracking-wider text-slate-500">{label}</p>
    <div className="flex gap-2">
      <Input data-testid={`${testId}-input`} type="date" lang="pt-BR" value={value} onChange={(e) => onChange(e.target.value)}
        className="h-8 bg-[#111622] border-white/[0.08] text-sm [color-scheme:dark]" />
      <Button data-testid={`${testId}-save`} size="sm" disabled={!value || busy || disabled} onClick={onSave}
        className="h-8 bg-white/10 hover:bg-white/15 text-slate-100">Salvar</Button>
    </div>
  </div>
);

// Chat-header control to set the due date, reschedule it or mark the month as paid.
export const DueDateControl = ({ conversationId, billing, onSaved }) => {
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState("");
  const [resched, setResched] = useState("");
  const [busy, setBusy] = useState(null);
  useEffect(() => { if (open) { setDue(billing?.due_date || ""); setResched(billing?.rescheduled_to || ""); } }, [open, billing]);

  const run = async (key, req, msg) => {
    setBusy(key);
    try { const r = await req(); toast.success(typeof msg === "function" ? msg(r.data) : msg); onSaved?.(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
    finally { setBusy(null); }
  };
  const base = `/conversations/${conversationId}/billing`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {billing ? (
          <button data-testid="due-date-trigger" type="button" className="hover:opacity-80 transition-opacity"><DueDateBadge billing={billing} testId="chat-due-badge" /></button>
        ) : (
          <Button data-testid="due-date-trigger" variant="ghost" size="sm" className="h-8 text-xs text-amber-300 hover:text-amber-200 hover:bg-amber-500/10 font-semibold"><CalendarClock className="h-4 w-4 mr-1" /> Vencimento</Button>
        )}
      </PopoverTrigger>
      <PopoverContent data-testid="due-date-popover" align="end" className="w-72 bg-[#0E121B] border-white/[0.08] text-slate-100 space-y-4">
        {billing && (
          <div className="space-y-1.5 rounded-md border border-white/[0.06] p-2.5">
            <Row label="Vencimento original" value={fmt(billing.due_date)} testId="due-original" />
            <Row label="Vencimento atual" value={fmt(billing.next_due)} testId="due-current" />
            {billing.rescheduled_to && <Row label="Reagendado para" value={fmt(billing.rescheduled_to)} testId="due-rescheduled" />}
            <Row label="Situação" value={STYLES[billing.status].label} testId="due-status" />
          </div>
        )}
        {billing?.gestao_client_id && <p data-testid="due-gestao-hint" className="text-[11px] text-emerald-300/90 rounded-lg bg-emerald-500/[0.08] px-2.5 py-2">Data da ficha da Gestão. Para pagar, use "Dar baixa" no cartão da Gestão: o vencimento avança nos dois lugares.</p>}
        {billing && !billing.gestao_client_id && (
          <Button data-testid="due-paid-btn" disabled={!!busy} onClick={() => run("paid", () => api.post(`${base}/paid`), "Pagamento registrado — vencimento avançou 1 mês")}
            className="w-full h-9 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {busy === "paid" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarCheck2 className="h-4 w-4 mr-1.5" />} Pago
          </Button>
        )}
        {billing && (
          <DateAction testId="due-reschedule" label={billing.gestao_client_id ? "Reagendar (até o próximo vencimento soma as 2 mensalidades)" : "Reagendar para (não muda a data original)"} value={resched} onChange={setResched} busy={busy === "resched"}
            onSave={() => run("resched", () => api.post(`${base}/reschedule`, { date: resched }),
              (d) => (d?.combined ? `Mensalidades somadas: ${(d.combined.amount_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} com vencimento em ${fmt(d.combined.to)}` : "Pagamento reagendado"))} />
        )}
        {billing?.combined && (
          <div data-testid="due-combined" className="rounded-lg border border-yellow-400/30 bg-yellow-400/[0.06] p-2.5 space-y-1.5">
            <p className="text-[11px] text-yellow-200">Mensalidades somadas: vencimento {fmt(billing.combined.from)} foi para {fmt(billing.combined.to)}.</p>
            <Button data-testid="due-uncombine-btn" size="sm" variant="outline" disabled={!!busy}
              onClick={() => window.confirm("Separar de novo as mensalidades e voltar ao vencimento anterior?") && run("uncombine", () => api.post(`${base}/uncombine`), "Mensalidades separadas, vencimento voltou")}
              className="h-8 w-full bg-transparent border-yellow-400/40 text-yellow-200 text-xs">
              {busy === "uncombine" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Desfazer reagendamento"}
            </Button>
          </div>
        )}
        {billing?.gestao_client_id && <ChatMuteControl mute={billing.mute} busy={busy === "mute"}
          onSave={(b) => run("mute", () => api.post(`/gestao/clients/${billing.gestao_client_id}/mute`, b), b.forever ? "Não vai receber mensagens automáticas" : b.until ? "Mensagens pausadas" : "Volta a receber mensagens")} />}
        <DateAction testId="due-original" label={billing ? "Alterar data original" : "Data de vencimento"} value={due} onChange={setDue} busy={busy === "due"}
          onSave={() => run("due", () => api.put(base, { due_date: due }), "Data de vencimento salva")} />
        {billing && !billing.gestao_client_id && (
          <button data-testid="due-clear-btn" type="button" onClick={() => run("clear", () => api.put(base, { due_date: null }), "Vencimento removido")}
            className="text-[11px] text-slate-500 hover:text-rose-300 underline">Remover vencimento</button>
        )}
      </PopoverContent>
    </Popover>
  );
};
