import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEffect, useState } from "react";
import { Hand, AlarmClock, Target, QrCode } from "lucide-react";
import { api } from "@/lib/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const Box = ({ testId, icon: Icon, title, desc, toggle, children }) => (
  <section data-testid={testId} className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
    <div className="flex items-start justify-between gap-4">
      <div className="flex gap-3">
        <div className="h-9 w-9 rounded-lg bg-emerald-500/10 grid place-items-center shrink-0"><Icon className="h-4 w-4 text-emerald-400" /></div>
        <div><h2 className="text-base font-semibold">{title}</h2><p className="text-xs text-slate-400 mt-0.5">{desc}</p></div>
      </div>
      {toggle}
    </div>
    <div className="mt-5">{children}</div>
  </section>
);

export function GreetingCard({ value, onChange }) {
  return (
    <Box testId="settings-greeting" icon={Hand} title="Saudação imediata"
      desc="Responde na hora quando o cliente inicia um contato (conversa nova, resolvida ou parada há 2h+). Não conta como atendimento e não para o alerta de espera. Fora do horário vale a mensagem de horário de atendimento."
      toggle={<Switch data-testid="greeting-toggle" checked={!!value.enabled} onCheckedChange={(v) => onChange({ ...value, enabled: v })} />}>
      <Label className="block mb-1.5 text-xs text-slate-400">Mensagem</Label>
      <Textarea data-testid="greeting-message" rows={2} maxLength={1000} value={value.message} onChange={(e) => onChange({ ...value, message: e.target.value })} className="bg-[#1A2130] border-white/[0.08]" />
    </Box>
  );
}

export function PixReplyCard({ value, onChange }) {
  const [replies, setReplies] = useState([]);
  useEffect(() => { api.get("/quick-replies").then((r) => setReplies(r.data)).catch(() => {}); }, []);
  const chosen = replies.find((q) => q.id === value.quick_reply_id);
  return (
    <Box testId="settings-pix-reply" icon={QrCode} title="PIX automático"
      desc="Quando o cliente escrever pedindo o PIX, o sistema envia na hora a resposta rápida com os seus dados (no máximo 1 vez a cada 30 min por conversa)."
      toggle={<Switch data-testid="pix-reply-toggle" checked={!!value.enabled} onCheckedChange={(v) => onChange({ ...value, enabled: v })} />}>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <Label className="block mb-1.5 text-xs text-slate-400">Resposta rápida enviada</Label>
          <Select value={value.quick_reply_id || ""} onValueChange={(v) => onChange({ ...value, quick_reply_id: v })}>
            <SelectTrigger data-testid="pix-reply-select" className="bg-[#1A2130] border-white/[0.08]"><SelectValue placeholder="Escolha a resposta com o PIX" /></SelectTrigger>
            <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
              {replies.map((q) => <SelectItem key={q.id} value={q.id} data-testid={`pix-reply-opt-${q.id}`}>/{q.shortcut} · {q.title}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="block mb-1.5 text-xs text-slate-400">Palavras que disparam (separe por vírgula)</Label>
          <Input data-testid="pix-reply-keywords" maxLength={300} value={value.keywords} onChange={(e) => onChange({ ...value, keywords: e.target.value })} className="bg-[#1A2130] border-white/[0.08]" />
        </div>
      </div>
      {chosen && <p data-testid="pix-reply-preview" className="mt-3 text-xs text-slate-400 whitespace-pre-wrap rounded-lg bg-white/[0.03] p-3">{chosen.content}</p>}
      {chosen?.attachments?.length > 0 && <p className="mt-1 text-[11px] text-amber-300">Só o texto é enviado automaticamente; os arquivos dessa resposta não vão junto.</p>}
    </Box>
  );
}

export function WaitAlertCard({ value, onChange }) {
  return (
    <Box testId="settings-wait-alert" icon={AlarmClock} title="Alerta de espera"
      desc="A conversa sem resposta de um atendente fica vermelha e toca um alarme para toda a equipe."
      toggle={<Switch data-testid="wait-alert-toggle" checked={!!value.enabled} onCheckedChange={(v) => onChange({ ...value, enabled: v })} />}>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-slate-400">Avisar depois de</span>
        <Input data-testid="wait-alert-minutes" type="number" min={1} max={240} value={value.minutes}
          onChange={(e) => onChange({ ...value, minutes: Math.max(1, Math.min(240, Number(e.target.value) || 1)) })} className="h-9 w-20 bg-[#1A2130] border-white/[0.08]" />
        <span className="text-slate-400">minutos sem resposta</span>
      </div>
    </Box>
  );
}

export function GoalsCard({ value, onChange, limit }) {
  const set = (k, patch) => onChange({ ...value, [k]: { ...value[k], ...patch } });
  const num = (k, f, min, max, step = 1) => (
    <Input data-testid={`goal-${k}-value`} type="number" min={min} max={max} step={step} value={value[k][f]}
      onChange={(e) => set(k, { [f]: Math.max(min, Math.min(max, Number(e.target.value) || min)) })} className="h-9 w-20 bg-[#1A2130] border-white/[0.08]" />
  );
  const row = (k, children) => (
    <label className="flex items-center gap-3 text-sm py-1.5">
      <Switch data-testid={`goal-${k}-toggle`} checked={!!value[k].enabled} onCheckedChange={(v) => set(k, { enabled: v })} />
      <span className={`flex flex-wrap items-center gap-2 ${value[k].enabled ? "" : "opacity-50"}`}>{children}</span>
    </label>
  );
  return (
    <Box testId="settings-goals" icon={Target} title="Meta do dia"
      desc="A mesma meta para todos os atendentes. Cada um vê a sua no menu lateral e ganha o selo quando bate todas as metas ligadas.">
      {row("fast", <>{num("fast", "pct", 1, 100)}<span className="text-slate-400">% dos contatos respondidos em até {limit} min (o limite do alerta de espera)</span></>)}
      {row("avg", <><span className="text-slate-400">Tempo médio de resposta até</span>{num("avg", "minutes", 1, 240)}<span className="text-slate-400">min</span></>)}
      {row("count", <><span className="text-slate-400">Pelo menos</span>{num("count", "n", 1, 1000)}<span className="text-slate-400">atendimentos no dia</span></>)}
    </Box>
  );
}
