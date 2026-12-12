import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Send, Square } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ReminderMedia } from "@/components/gestao/ReminderExtras";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const KEY = "gestao-bulk-msg";
const DEFAULT = "Olá, {nome}! Passando para lembrar que o seu plano {plano} de {valor} vence em {vencimento}.\nPara renovar é só pagar pelo Pix e mandar o comprovante aqui. Obrigado! {empresa}";
const VARS = ["{nome}", "{valor}", "{vencimento}", "{plano}", "{servidor}", "{pix}", "{empresa}"];

// Sends a WhatsApp charge to every client of the current filter, spaced out, with live progress.
export function BulkChargeDialog({ open, onOpenChange, filters }) {
  const [msg, setMsg] = useState(() => localStorage.getItem(KEY) || DEFAULT);
  const [pv, setPv] = useState(null);
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState(null);
  useEffect(() => {  // a send already running (e.g. after a reload) opens straight on its progress
    if (open && !job) api.get("/gestao/charge-bulk/latest").then((r) => r.data?.status === "running" && setJob(r.data)).catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || job) return;
    const t = setTimeout(() => api.post("/gestao/charge-bulk/preview", { ...filters, message: msg }).then((r) => setPv(r.data)).catch(() => setPv(null)), 400);
    return () => clearTimeout(t);
  }, [open, msg, JSON.stringify(filters), job]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!job || job.status !== "running") return;
    const t = setInterval(() => api.get(`/gestao/charge-bulk/${job.id}`).then((r) => setJob(r.data)).catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [job]);
  const start = async () => {
    setBusy(true);
    localStorage.setItem(KEY, msg);
    try {
      const r = await api.post("/gestao/charge-bulk", { ...filters, message: msg, media });
      setJob({ id: r.data.id, status: "running", total: r.data.total, done: 0, sent: 0, failed: 0 });
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível iniciar o envio"); }
    finally { setBusy(false); }
  };
  const stop = () => api.post(`/gestao/charge-bulk/${job.id}/stop`).then(() => setJob({ ...job, status: "stopped" }));
  const close = (v) => { onOpenChange(v); if (!v && job?.status !== "running") setJob(null); };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent data-testid="bulk-charge-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-lg">
        <DialogHeader><DialogTitle>Cobrar pelo WhatsApp</DialogTitle></DialogHeader>
        {job ? (
          <div data-testid="bulk-charge-progress" className="space-y-3">
            <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden"><div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${(job.done / Math.max(1, job.total)) * 100}%` }} /></div>
            <p className="text-sm">{job.done} de {job.total} · <span className="text-emerald-300">{job.sent} enviadas</span>{job.failed ? <span className="text-rose-300"> · {job.failed} com falha</span> : null}</p>
            <p className="text-xs text-slate-400">{job.status === "running" ? "Enviando aos poucos (uma a cada 4–8 segundos) para o WhatsApp não bloquear o número. Pode fechar esta janela." : job.status === "done" ? "Envio concluído." : "Envio interrompido."}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <Textarea data-testid="bulk-charge-message" rows={5} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={2000} className="bg-[#0B0E14] border-white/[0.08] text-sm" />
            <ReminderMedia id="bulk" media={media} onChange={setMedia} />
            <div className="flex flex-wrap gap-1">{VARS.map((v) => <button key={v} type="button" data-testid={`bulk-var-${v.slice(1, -1)}`} onClick={() => setMsg(msg + v)} className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] text-slate-400 hover:text-emerald-300">{v}</button>)}</div>
            {pv && (
              <div data-testid="bulk-charge-preview" className="rounded-lg border border-white/[0.07] p-3 text-xs space-y-2">
                <p><span data-testid="bulk-charge-count" className="font-semibold text-emerald-300">{pv.clients} cliente(s)</span> vão receber{pv.no_phone ? ` · ${pv.no_phone} sem telefone` : ""}{pv.done_today ? ` · ${pv.done_today} já cobrados hoje` : ""}</p>
                {pv.sample && <div className="rounded-lg bg-emerald-900/30 p-2 whitespace-pre-wrap text-slate-200"><span className="block text-[10px] text-slate-500 mb-1">Exemplo para {pv.sample.client}</span>{pv.sample.text}</div>}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {job?.status === "running" ? <Button data-testid="bulk-charge-stop" variant="outline" onClick={stop} className="border-rose-500/40 text-rose-300 bg-transparent"><Square className="h-3.5 w-3.5 mr-1" /> Parar envio</Button>
            : !job && <Button data-testid="bulk-charge-send" disabled={busy || !pv?.clients || !msg.trim()} onClick={start} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Send className="h-4 w-4 mr-1" /> Enviar para {pv?.clients || 0}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
