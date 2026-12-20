import { useState } from "react";
import { toast } from "sonner";
import { BadgePercent, X } from "lucide-react";
import { api } from "@/lib/api";
import { brl, toCents } from "@/components/gestao/shared";

// One-off discount (e.g. referral): on this open monthly charge, or saved for the next one. After the baixa the value goes back to normal.
export function ChatDiscount({ client, charge, onDone }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("Indicação");
  const [when, setWhen] = useState(charge ? "now" : "next");
  const [busy, setBusy] = useState(false);
  const pending = client.discount_next;
  const send = async (cents, w = when) => {
    setBusy(true);
    try {
      await api.post(`/gestao/clients/${client.id}/discount`, { cents, note, when: w });
      toast.success(cents ? (w === "now" ? "Desconto aplicado nesta mensalidade" : "Desconto salvo para a próxima mensalidade") : "Desconto removido");
      setOpen(false); setValue(""); onDone();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível aplicar o desconto"); }
    setBusy(false);
  };
  return (
    <div className="mt-2">
      {charge?.carried_cents > 0 && <p data-testid="chat-carried-note" className="text-[11px] text-yellow-300">{charge.carried_note}: {brl(charge.carried_cents)} + mensalidade do mês</p>}
      {charge?.discount_cents > 0 && <p data-testid="chat-discount-now" className="text-[11px] text-amber-300 flex items-center gap-1"><BadgePercent className="h-3 w-3" /> Desconto de {brl(charge.discount_cents)} nesta mensalidade ({charge.discount_note})
        <button type="button" data-testid="chat-discount-now-remove" disabled={busy} onClick={() => send(0, "now")} title="Remover" className="ml-auto text-slate-400 hover:text-rose-300"><X className="h-3 w-3" /></button></p>}
      {pending?.cents > 0 && <p data-testid="chat-discount-next" className="text-[11px] text-sky-300 flex items-center gap-1"><BadgePercent className="h-3 w-3" /> {brl(pending.cents)} de desconto salvo para a próxima ({pending.note})
        <button type="button" data-testid="chat-discount-next-remove" disabled={busy} onClick={() => send(0, "next")} title="Remover" className="ml-auto text-slate-400 hover:text-rose-300"><X className="h-3 w-3" /></button></p>}
      {!open ? (
        <button type="button" data-testid="chat-discount-open" onClick={() => setOpen(true)} className="mt-1 text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1"><BadgePercent className="h-3.5 w-3.5" /> Desconto de indicação</button>
      ) : (
        <div data-testid="chat-discount-form" className="mt-1.5 space-y-1.5 rounded-md border border-amber-400/20 bg-amber-400/[0.04] p-2">
          <div className="flex gap-1.5">
            <input data-testid="chat-discount-value" inputMode="decimal" placeholder="R$ 10,00" value={value} onChange={(e) => setValue(e.target.value)} className="h-8 w-24 rounded-md bg-[#0B0E14] border border-white/[0.08] px-2 text-xs" />
            <input data-testid="chat-discount-note" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} className="h-8 flex-1 min-w-0 rounded-md bg-[#0B0E14] border border-white/[0.08] px-2 text-xs" />
          </div>
          <div className="flex gap-1">
            {[["now", "Nesta mensalidade"], ["next", "Na próxima"]].map(([w, l]) => (
              <button key={w} type="button" data-testid={`chat-discount-when-${w}`} disabled={w === "now" && !charge} onClick={() => setWhen(w)}
                className={`h-7 flex-1 rounded-md text-[11px] border disabled:opacity-40 ${when === w ? "border-amber-400/50 bg-amber-400/10 text-amber-200" : "border-white/[0.08] text-slate-400"}`}>{l}</button>
            ))}
          </div>
          <div className="flex gap-1.5 justify-end">
            <button type="button" data-testid="chat-discount-cancel" onClick={() => setOpen(false)} className="h-7 px-2 text-[11px] text-slate-400">Cancelar</button>
            <button type="button" data-testid="chat-discount-save" disabled={busy || !toCents(value)} onClick={() => send(toCents(value))} className="h-7 px-3 rounded-md bg-amber-400 text-amber-950 text-[11px] font-semibold disabled:opacity-50">Aplicar</button>
          </div>
        </div>
      )}
    </div>
  );
}
