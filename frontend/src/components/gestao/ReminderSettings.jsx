import { useEffect, useState } from "react";
import { BellRing, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { fieldCls } from "@/components/gestao/shared";

// Daily 9am WhatsApp reminders for installments due today or overdue (every day until paid).
export function ReminderSettings({ onRun }) {
  const [s, setS] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/gestao/settings").then((r) => setS(r.data)); }, []);
  const save = async (next, msg) => {
    try { setS((await api.put("/gestao/settings", next)).data); toast.success(msg); } catch { toast.error("Não foi possível salvar"); }
  };
  const runNow = async () => {
    setBusy(true);
    try {
      const r = (await api.post("/gestao/reminders/run")).data;
      const sent = (r.queued || 0) + (r.local || 0);
      toast[sent ? "success" : "message"](sent ? `Lembrete enviado para ${sent} cliente(s)` : r.failed ? "WhatsApp desconectado: lembretes não saíram" : "Nenhum lembrete pendente hoje");
      onRun?.();
    } catch { toast.error("Não foi possível enviar"); } finally { setBusy(false); }
  };
  if (!s) return null;
  return (
    <div data-testid="greminder-card" className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4">
      <div className="flex items-center gap-3">
        <BellRing className="h-4 w-4 text-emerald-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold">Lembrete automático no WhatsApp</p>
          <p className="text-[11px] text-slate-400">Todo dia às 9h para quem tem parcela vencendo hoje ou vencida, até pagar.</p>
        </div>
        <Switch data-testid="greminder-toggle" checked={s.reminders_enabled} onCheckedChange={(v) => save({ ...s, reminders_enabled: v }, v ? "Lembretes automáticos ligados" : "Lembretes automáticos desligados")} />
      </div>
      <div className="flex gap-2 mt-3 flex-wrap">
        <Button data-testid="greminder-run" size="sm" disabled={busy} onClick={runNow} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Enviar lembretes agora</Button>
        <Button data-testid="greminder-edit" size="sm" variant="ghost" onClick={() => setOpen(!open)} className="h-8 text-slate-400">Mensagem <ChevronDown className={`h-3.5 w-3.5 ml-1 transition-transform ${open ? "rotate-180" : ""}`} /></Button>
      </div>
      {open && (
        <div className="mt-3">
          <Textarea data-testid="greminder-template" rows={5} value={s.reminder_template} onChange={(e) => setS({ ...s, reminder_template: e.target.value })} className={fieldCls} />
          <p className="text-[11px] text-slate-500 mt-1">Use {"{nome}"}, {"{parcelas}"}, {"{valor}"}, {"{vencimento}"} e {"{empresa}"}.</p>
          <Button data-testid="greminder-save" size="sm" disabled={!s.reminder_template.trim()} onClick={() => save(s, "Mensagem salva")} className="mt-2 h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Salvar mensagem</Button>
        </div>
      )}
    </div>
  );
}
