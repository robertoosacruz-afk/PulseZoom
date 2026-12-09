import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Hand, AlarmClock } from "lucide-react";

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
