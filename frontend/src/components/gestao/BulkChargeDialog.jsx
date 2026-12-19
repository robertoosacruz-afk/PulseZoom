import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Send, Square, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ReminderMedia } from "@/components/gestao/ReminderExtras";
import { PromoFiles } from "@/components/gestao/PromoFiles";
import { BulkWhen, BulkScheduledList, fmtWhen } from "@/components/gestao/BulkSchedule";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const KEY = "gestao-bulk-msg";
const DEFAULT = "Olá, {nome}! Passando para lembrar que o seu plano {plano} de {valor} vence em {vencimento}.\nPara renovar é só pagar pelo Pix e mandar o comprovante aqui. Obrigado! {empresa}";
const PROMO_KEY = "gestao-promo-msg";
const PROMO_DEFAULT = "Olá, {nome}! 🎉 Promoção especial da {empresa} para você:\n\n";
const VARS = ["{nome}", "{valor}", "{vencimento}", "{plano}", "{servidor}", "{pix}", "{empresa}"];

// Sends a WhatsApp charge to every client of the current filter, spaced out, with live progress.
export function BulkChargeDialog({ open, onOpenChange, filters, promo = false }) {
  const key = promo ? PROMO_KEY : KEY;
  const [msg, setMsg] = useState(() => localStorage.getItem(key) || (promo ? PROMO_DEFAULT : DEFAULT));
  const [files, setFiles] = useState([]);
  const [pv, setPv] = useState(null);
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState(null);
  const [repeat, setRepeat] = useState(true);
  const [when, setWhen] = useState(null);
  const [tick, setTick] = useState(0);
  const [gap, setGap] = useState(() => Number(localStorage.getItem("gestao-bulk-gap")) || 20);
  const secs = Math.min(600, Math.max(5, Number(gap) || 20));
  useEffect(() => {  // a send already running (e.g. after a reload) opens straight on its progress
    if (open && !job) api.get("/gestao/charge-bulk/latest").then((r) => r.data?.status === "running" && setJob(r.data)).catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || job) return;
    const t = setTimeout(() => api.post("/gestao/charge-bulk/preview", { ...filters, message: msg, repeat, kind: promo ? "promo" : "charge" }).then((r) => setPv(r.data)).catch(() => setPv(null)), 400);
    return () => clearTimeout(t);
  }, [open, msg, JSON.stringify(filters), job, repeat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!job || job.status !== "running") return;
    const t = setInterval(() => api.get(`/gestao/charge-bulk/${job.id}`).then((r) => setJob(r.data)).catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [job]);
  const start = async () => {
    setBusy(true);
    localStorage.setItem(key, msg);
    localStorage.setItem("gestao-bulk-gap", String(secs));
    try {
      const r = await api.post("/gestao/charge-bulk", { ...filters, message: msg, media: promo ? null : media, repeat, interval_s: secs, start_at: when, kind: promo ? "promo" : "charge", files: promo ? files.map((f) => f.file_id) : [] });
      if (when) { toast.success(`${promo ? "Promoção" : "Cobrança"} agendada para ${fmtWhen(when)}`); setWhen(null); setTick((x) => x + 1); return; }
      setJob({ id: r.data.id, status: "running", total: r.data.total, done: 0, sent: 0, failed: 0 });
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível iniciar o envio"); }
    finally { setBusy(false); }
  };
  const stop = () => api.post(`/gestao/charge-bulk/${job.id}/stop`).then(() => setJob({ ...job, status: "stopped" }));
  const close = (v) => { onOpenChange(v); if (!v && job?.status !== "running") setJob(null); };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent data-testid="bulk-charge-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-lg max-h-[92vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
        <DialogHeader><DialogTitle>{promo ? "Promoção em massa pelo WhatsApp" : "Cobrar pelo WhatsApp"}</DialogTitle></DialogHeader>
        {job ? (
          <div data-testid="bulk-charge-progress" className="space-y-3">
            <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden"><div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${(job.done / Math.max(1, job.total)) * 100}%` }} /></div>
            <p className="text-sm">{job.done} de {job.total} · <span className="text-emerald-300">{job.sent} enviadas</span>{job.failed ? <span className="text-rose-300"> · {job.failed} com falha</span> : null}</p>
            <p className="text-xs text-slate-400">{job.status === "running" ? `Enviando aos poucos (uma a cada ${job.interval_s || 20} segundos, mais ou menos) para o WhatsApp não bloquear o número. Pode fechar esta janela.` : job.status === "done" ? "Envio concluído." : "Envio interrompido."}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <BulkScheduledList refresh={`${open}-${tick}`} />
            <Textarea data-testid="bulk-charge-message" rows={5} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={2000} className="bg-[#0B0E14] border-white/[0.08] text-sm" />
            {promo ? <PromoFiles files={files} onChange={setFiles} /> : <ReminderMedia id="bulk" media={media} onChange={setMedia} />}
            <div className="flex flex-wrap gap-1">{VARS.map((v) => <button key={v} type="button" data-testid={`bulk-var-${v.slice(1, -1)}`} onClick={() => setMsg(msg + v)} className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] text-slate-400 hover:text-emerald-300">{v}</button>)}</div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-white/[0.07] p-3">
              {!promo && <label className="flex items-center gap-2 text-xs text-slate-300 col-span-2 sm:col-span-1">
                <Switch data-testid="bulk-charge-repeat" checked={repeat} onCheckedChange={setRepeat} />
                Enviar também para quem já foi cobrado hoje
              </label>}
              <label className="flex items-center gap-2 text-xs text-slate-300 col-span-2 sm:col-span-1">
                Esperar
                <Input data-testid="bulk-charge-interval" type="number" min={5} max={600} value={gap} onChange={(e) => setGap(e.target.value)} className="h-8 w-20 bg-[#0B0E14] border-white/[0.08] text-xs" />
                segundos entre cada cliente
              </label>
            </div>
            <BulkWhen when={when} onChange={setWhen} />
            <div data-testid="bulk-charge-warning" className={`flex gap-2 rounded-lg border px-3 py-2 text-[11px] ${secs < 15 ? "border-rose-500/40 bg-rose-500/10 text-rose-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}>
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{secs < 15 ? "Intervalo muito curto: o WhatsApp pode bloquear o seu número. " : ""}Envie devagar: use 20 segundos ou mais, evite mais de 200 mensagens por dia e não mande a mesma cobrança várias vezes seguidas para quem não responde.
                {pv?.clients ? ` Tempo estimado: cerca de ${Math.max(1, Math.round((pv.clients * secs) / 60))} min.` : ""}</p>
            </div>
            {pv && (
              <div data-testid="bulk-charge-preview" className="rounded-lg border border-white/[0.07] p-3 text-xs space-y-2">
                <p><span data-testid="bulk-charge-count" className="font-semibold text-emerald-300">{pv.clients} cliente(s)</span> vão receber{pv.no_phone ? ` · ${pv.no_phone} sem telefone` : ""}{pv.done_today ? ` · ${pv.done_today} já cobrados hoje${repeat ? " (recebem de novo)" : " (ficam de fora)"}` : ""}{pv.paused ? ` · ${pv.paused} com mensagens pausadas` : ""}</p>
                {pv.sample && <div className="rounded-lg bg-emerald-900/30 p-2 whitespace-pre-wrap text-slate-200"><span className="block text-[10px] text-slate-500 mb-1">Exemplo para {pv.sample.client}</span>{pv.sample.text}</div>}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {job?.status === "running" ? <Button data-testid="bulk-charge-stop" variant="outline" onClick={stop} className="border-rose-500/40 text-rose-300 bg-transparent"><Square className="h-3.5 w-3.5 mr-1" /> Parar envio</Button>
            : !job && <Button data-testid="bulk-charge-send" disabled={busy || (!when && !pv?.clients) || (!msg.trim() && !(promo && files.length)) || (when && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when))} onClick={start} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Send className="h-4 w-4 mr-1" /> {when ? `Agendar para ${fmtWhen(when)}` : `Enviar para ${pv?.clients || 0}`}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
