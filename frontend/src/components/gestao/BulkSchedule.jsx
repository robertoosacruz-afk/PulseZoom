import { useEffect, useState } from "react";
import { CalendarClock, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { todayISO } from "@/components/gestao/shared";

const QUARTERS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
export const fmtWhen = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)} às ${s.slice(11, 16)}`;

// "Agora" or "Agendar" (day + time in 15-minute steps, matching the automatic run every 15 min).
export function BulkWhen({ when, onChange }) {
  const scheduled = when !== null;
  const [day, time] = scheduled ? when.split("T") : ["", ""];
  const pill = (on) => `rounded-full border px-3 py-1 text-xs transition-colors ${on ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.1] text-slate-400 hover:text-slate-200"}`;
  return (
    <div className="rounded-lg border border-white/[0.07] p-3 space-y-2">
      <div className="flex items-center gap-2 text-xs text-slate-300">
        Quando enviar:
        <button type="button" data-testid="bulk-when-now" onClick={() => onChange(null)} className={pill(!scheduled)}>Agora</button>
        <button type="button" data-testid="bulk-when-schedule" onClick={() => onChange(`${todayISO()}T${QUARTERS.find((q) => q > new Date().toTimeString().slice(0, 5)) || "08:00"}`)} className={pill(scheduled)}>
          <CalendarClock className="inline h-3 w-3 mr-1" />Agendar</button>
      </div>
      {scheduled && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <Input data-testid="bulk-when-day" type="date" min={todayISO()} value={day} onChange={(e) => onChange(`${e.target.value}T${time}`)} className="h-8 w-40 bg-[#0B0E14] border-white/[0.08] text-xs" />
          <select data-testid="bulk-when-time" value={time} onChange={(e) => onChange(`${day}T${e.target.value}`)} className="h-8 rounded-md bg-[#0B0E14] border border-white/[0.08] px-2 text-xs">
            {QUARTERS.map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
          <span className="text-[11px] text-slate-500">Começa sozinho nesse horário (pode levar alguns minutos). Quem pagar até lá não recebe. Ao terminar, você recebe um aviso no WhatsApp do Resumo diário com quantos receberam.</span>
        </div>
      )}
    </div>
  );
}

// Scheduled bulk charges waiting to start, with cancel.
export function BulkScheduledList({ refresh }) {
  const [items, setItems] = useState([]);
  const load = () => api.get("/gestao/charge-bulk/scheduled").then((r) => setItems(r.data)).catch(() => {});
  useEffect(() => { load(); }, [refresh]);
  const cancel = async (id) => {
    try { await api.post(`/gestao/charge-bulk/${id}/cancel`); toast.success("Agendamento cancelado"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível cancelar"); }
  };
  if (!items.length) return null;
  return (
    <div data-testid="bulk-scheduled-list" className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 space-y-2">
      <p className="text-xs font-semibold text-sky-200 flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" /> Cobranças agendadas</p>
      {items.map((j) => (
        <div key={j.id} data-testid={`bulk-scheduled-${j.id}`} className="flex items-start gap-2 text-[11px] text-slate-300">
          <div className="flex-1 min-w-0">
            <p><b className="text-sky-200">{fmtWhen(j.start_at)}</b> · {j.label} · a cada {j.interval_s}s{j.has_media ? " · com mídia" : ""}</p>
            <p className="truncate text-slate-500">{j.message}</p>
          </div>
          <button type="button" data-testid={`bulk-scheduled-cancel-${j.id}`} onClick={() => cancel(j.id)} title="Cancelar agendamento" className="p-1 text-slate-400 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button>
        </div>
      ))}
    </div>
  );
}
