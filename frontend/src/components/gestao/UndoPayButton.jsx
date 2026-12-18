import { useState } from "react";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { api } from "@/lib/api";
import { brl, fmtDate } from "@/components/gestao/shared";

// Undo a baixa made by mistake: the charge is open again (and the plan due date goes back with it).
export function UndoPayButton({ rec, onDone }) {
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    if (!window.confirm(`Desfazer a baixa de ${rec.client_name || "cliente"} (${brl(rec.amount_cents)}, vence ${fmtDate(rec.due_date)})? Ela volta a ficar em aberto${rec.plan_client_id ? " e o vencimento do cliente volta para essa data" : ""}.`)) return;
    setBusy(true);
    try { await api.post(`/gestao/receivables/${rec.id}/undo`); toast.success("Baixa desfeita"); onDone?.(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível desfazer"); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" data-testid={`grec-undo-${rec.id}`} disabled={busy} onClick={undo}
      className="h-8 rounded-md border border-amber-500/40 px-2.5 text-xs text-amber-300 hover:bg-amber-500/10 transition-colors inline-flex items-center gap-1 disabled:opacity-50">
      <Undo2 className="h-3.5 w-3.5" /> Desfazer baixa
    </button>
  );
}
