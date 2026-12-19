import { useEffect, useRef, useState } from "react";
import { TagChips, ReminderMedia } from "@/components/gestao/ReminderExtras";
import { BellRing, ChevronDown, Eye } from "lucide-react";
import { brl } from "@/components/gestao/shared";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fieldCls } from "@/components/gestao/shared";
import { ReceiptTemplateCard } from "@/components/gestao/ReceiptTemplateCard";
import { ReminderProgress } from "@/components/gestao/ReminderProgress";

const KINDS = [["before", "Vence em 3 dias", "Aviso antecipado"], ["today", "Vence hoje", "No dia do vencimento"], ["overdue", "Vencidos", "Todo dia até pagar"]];

const MEDIA_URL = (m) => `${process.env.REACT_APP_BACKEND_URL}/api/media/${m.file_id}`;

export function Preview({ p, id, media }) {
  if (!p) return null;
  return (
    <div data-testid={`greminder-${id}-preview`} className="mt-3 rounded-lg bg-[#0b141a] p-3">
      <p className="text-[11px] text-slate-400 mb-2">
        {!p.enabled ? "Aviso desligado: ninguém recebe até você ligar. " : ""}{p.clients ? `Vai para ${p.clients} cliente(s) · ${p.installments} parcela(s) · ${brl(p.total_cents)}` : "Ninguém para avisar agora"}
        {p.done_today ? ` · ${p.done_today} já avisado(s) hoje` : ""}{p.no_phone ? ` · ${p.no_phone} sem telefone` : ""}
      </p>
      {p.sample ? (
        <div className="ml-auto max-w-[90%] w-fit rounded-lg rounded-tr-none bg-[#005c4b] px-3 py-2 text-[13px] text-white whitespace-pre-wrap shadow">
          {media && (media.kind === "video"
            ? <video data-testid={`greminder-${id}-preview-media`} src={MEDIA_URL(media)} controls className="mb-2 max-h-56 rounded-md" />
            : <img data-testid={`greminder-${id}-preview-media`} src={MEDIA_URL(media)} alt="" className="mb-2 max-h-56 rounded-md object-contain" />)}
          {p.sample.text}<p className="text-[10px] text-white/60 text-right mt-1">para {p.sample.client}</p>
        </div>
      ) : <p className="text-[11px] text-slate-500">A prévia aparece quando houver um cliente nesse aviso.</p>}
    </div>
  );
}

function KindRow({ id, label, hint, cfg, onChange, preview, onSave, dirty }) {
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState(false);
  const ta = useRef(null);
  return (
    <div data-testid={`greminder-${id}`} className="rounded-lg border border-white/[0.06] p-3">
      <div className="flex items-center gap-3 flex-wrap">
        <Switch data-testid={`greminder-${id}-toggle`} checked={cfg.enabled} onCheckedChange={(enabled) => onChange({ ...cfg, enabled })} />
        <div className="flex-1 min-w-[120px]"><p className="text-sm font-medium">{label}</p><p className="text-[11px] text-slate-500">{hint}</p></div>
        <Input data-testid={`greminder-${id}-time`} type="time" value={cfg.time} onChange={(e) => onChange({ ...cfg, time: e.target.value })} className={`${fieldCls} h-9 w-[110px]`} />
        {preview && <span data-testid={`greminder-${id}-count`} className="text-[11px] text-emerald-300 tabular-nums">{preview.enabled ? `${preview.clients} cliente(s)` : "desligado"}</span>}
        <button type="button" data-testid={`greminder-${id}-preview-btn`} onClick={() => setShow(!show)} className={`text-xs flex items-center gap-1 ${show ? "text-emerald-300" : "text-slate-400 hover:text-slate-200"}`}><Eye className="h-3.5 w-3.5" /> Prévia</button>
        <button type="button" data-testid={`greminder-${id}-edit`} onClick={() => setOpen(!open)} className="text-xs text-slate-400 hover:text-slate-200 flex items-center">Mensagem <ChevronDown className={`h-3.5 w-3.5 ml-0.5 transition-transform ${open ? "rotate-180" : ""}`} /></button>
      </div>
      {show && <Preview p={preview} id={id} media={cfg.media} />}
      {open && (
        <>
          <Textarea ref={ta} data-testid={`greminder-${id}-template`} rows={4} value={cfg.template} onChange={(e) => onChange({ ...cfg, template: e.target.value })} className={`${fieldCls} mt-3`} />
          <TagChips id={id} textareaRef={ta} value={cfg.template} onChange={(template) => onChange({ ...cfg, template })} />
          <ReminderMedia id={id} media={cfg.media} onChange={(media) => onChange({ ...cfg, media })} />
          <div className="mt-2 flex justify-end"><Button data-testid={`greminder-${id}-save`} size="sm" disabled={!dirty} onClick={onSave} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Salvar mensagem</Button></div>
        </>
      )}
    </div>
  );
}

// WhatsApp reminders: due in 3 days, due today and overdue — each with its own time, switch and message.
export function ReminderSettings({ onRun }) {
  const [s, setS] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState({});
  const [pix, setPix] = useState("");
  const [gap, setGap] = useState(20);
  const [kick, setKick] = useState(0);
  const [receipt, setReceipt] = useState(null);
  const loadPreview = () => api.get("/gestao/reminders/preview").then((r) => setPreview(r.data)).catch(() => {});
  useEffect(() => { api.get("/gestao/settings").then((r) => { setS(r.data.reminders); setPix(r.data.pix_key || ""); setGap(r.data.interval_s || 20); setReceipt(r.data.receipt); }); loadPreview(); }, []);
  const change = (id, cfg) => { setS({ ...s, [id]: cfg }); setDirty(true); };
  const save = async () => {
    if (Object.values(s).some((k) => !k.template.trim() || !k.time)) return toast.error("Preencha o horário e a mensagem de cada aviso");
    try { setS((await api.put("/gestao/settings", { reminders: s, pix_key: pix, interval_s: Math.min(600, Math.max(5, Number(gap) || 20)) })).data.reminders); setDirty(false); toast.success("Avisos salvos"); loadPreview(); } catch (e) { const d = e.response?.data?.detail; toast.error(typeof d === "string" ? d : "Não foi possível salvar: confira se a mensagem não passou de 2000 letras"); }
  };
  const runNow = async () => {
    setBusy(true);
    try {
      const r = (await api.post("/gestao/reminders/run")).data;
      toast[r.started ? "success" : "message"](r.started ? `Enviando para ${r.clients} cliente(s), um a cada ${r.interval_s}s. Acompanhe em Financeiro > Envios.` : r.offline ? "WhatsApp desconectado: lembretes não saíram" : "Nenhum lembrete pendente agora");
      onRun?.(); loadPreview(); setTimeout(() => setKick((k) => k + 1), 800);
    } catch { toast.error("Não foi possível enviar"); } finally { setBusy(false); }
  };
  if (!s) return null;
  return (
    <>
    <div data-testid="greminder-card" className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-4">
      <p className="text-sm font-semibold flex items-center gap-2"><BellRing className="h-4 w-4 text-emerald-400" /> Lembretes automáticos no WhatsApp</p>
      <p className="text-[11px] text-slate-400 mt-0.5">Escolha o horário de cada aviso. Cada parcela recebe no máximo um lembrete por dia.</p>
      <div className="mt-3 space-y-2">{KINDS.map(([id, label, hint]) => <KindRow key={id} id={id} label={label} hint={hint} cfg={s[id]} preview={preview[id]} onChange={(c) => change(id, c)} onSave={save} dirty={dirty} />)}</div>
      <p className="text-[11px] text-slate-500 mt-2">Abra "Mensagem" e toque nas etiquetas para colocar nome, valor, vencimento, dia, plano, Pix, parcelas ou empresa.</p>
      <div className="mt-3 max-w-md">
        <p className="text-xs text-slate-400">Chave Pix usada na etiqueta Pix</p>
        <Input data-testid="greminder-pix-key" value={pix} onChange={(e) => { setPix(e.target.value); setDirty(true); }} placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" className={`${fieldCls} mt-1 h-9`} />
      </div>
      <div className="mt-3 max-w-md">
        <p className="text-xs text-slate-400">Tempo entre um envio e outro</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Input data-testid="greminder-interval" type="number" min={5} max={600} value={gap} onChange={(e) => { setGap(e.target.value); setDirty(true); }} className={`${fieldCls} h-9 w-24`} />
          <span className="text-xs text-slate-400">segundos</span>
          {[10, 30, 60].map((v) => (
            <button key={v} type="button" data-testid={`greminder-interval-${v}`} onClick={() => { setGap(v); setDirty(true); }}
              className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${Number(gap) === v ? "border-emerald-500 text-emerald-300 bg-emerald-500/10" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{v < 60 ? `${v}s` : "1 min"}</button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500 mt-1">Os lembretes saem um cliente por vez, com essa pausa, para o WhatsApp não bloquear o número (de 5 a 600 segundos).</p>
      </div>
      <div className="flex gap-2 mt-3 flex-wrap">
        <Button data-testid="greminder-save" size="sm" disabled={!dirty} onClick={save} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Salvar avisos</Button>
        <Button data-testid="greminder-run" size="sm" variant="outline" disabled={busy} onClick={runNow} className="h-8 bg-transparent border-white/[0.1]">Enviar lembretes agora</Button>
      </div>
      <ReminderProgress kick={kick} />
    </div>
    {receipt && <div className="mt-4"><ReceiptTemplateCard initial={receipt} /></div>}
    </>
  );
}
