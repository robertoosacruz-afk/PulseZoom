import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Shuffle, Clock, PhoneOff, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";

const DAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

const Card = ({ icon: Icon, title, desc, toggle, children, testId }) => (
  <section data-testid={testId} className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-6">
    <div className="flex items-start justify-between gap-4">
      <div className="flex gap-3">
        <div className="h-9 w-9 rounded-lg bg-emerald-500/10 grid place-items-center shrink-0"><Icon className="h-4 w-4 text-emerald-400" /></div>
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-xs text-slate-400 mt-0.5">{desc}</p>
        </div>
      </div>
      {toggle}
    </div>
    <div className="mt-5">{children}</div>
  </section>
);

function DistributionCard({ value, onChange }) {
  return (
    <Card testId="settings-distribution" icon={Shuffle} title="Distribuição automática"
      desc="Cada conversa nova vai para um atendente marcado como disponível."
      toggle={<Switch data-testid="distribution-toggle" checked={value.enabled} onCheckedChange={(v) => onChange({ ...value, enabled: v })} />}>
      <RadioGroup value={value.mode} onValueChange={(mode) => onChange({ ...value, mode })} className="grid sm:grid-cols-2 gap-3" disabled={!value.enabled}>
        {[
          ["least_busy", "Quem tem menos conversas abertas", "Equilibra a carga da equipe."],
          ["round_robin", "Rodízio, um de cada vez", "Segue a ordem da equipe."],
        ].map(([k, label, hint]) => (
          <Label key={k} htmlFor={`mode-${k}`} className={`flex gap-3 items-start rounded-xl border p-4 cursor-pointer ${value.mode === k ? "border-emerald-500/50 bg-emerald-500/5" : "border-white/[0.08]"} ${value.enabled ? "" : "opacity-50"}`}>
            <RadioGroupItem id={`mode-${k}`} value={k} data-testid={`mode-${k}`} className="mt-0.5" />
            <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-slate-400 mt-0.5 font-normal">{hint}</span></span>
          </Label>
        ))}
      </RadioGroup>
    </Card>
  );
}

function HoursCard({ value, onChange }) {
  const setDay = (i, patch) => onChange({ ...value, days: value.days.map((d) => (d.day === i ? { ...d, ...patch } : d)) });
  return (
    <Card testId="settings-hours" icon={Clock} title="Horário de atendimento"
      desc="Fora desse horário, o cliente recebe a mensagem automática (no máximo 1 vez a cada 12h por conversa)."
      toggle={<Switch data-testid="hours-toggle" checked={value.enabled} onCheckedChange={(v) => onChange({ ...value, enabled: v })} />}>
      <div className="space-y-2">
        {value.days.map((d) => (
          <div key={d.day} data-testid={`day-row-${d.day}`} className="flex flex-wrap items-center gap-3 rounded-lg bg-[#0A0D14]/60 border border-white/[0.05] px-3 py-2">
            <Switch data-testid={`day-open-${d.day}`} checked={d.open} onCheckedChange={(v) => setDay(d.day, { open: v })} />
            <span className="w-20 text-sm">{DAY_NAMES[d.day]}</span>
            {d.open ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Input data-testid={`day-start-${d.day}`} type="time" value={d.start} onChange={(e) => setDay(d.day, { start: e.target.value })} className="h-8 w-28 bg-[#111622] border-white/[0.08]" />
                até
                <Input data-testid={`day-end-${d.day}`} type="time" value={d.end} onChange={(e) => setDay(d.day, { end: e.target.value })} className="h-8 w-28 bg-[#111622] border-white/[0.08]" />
              </div>
            ) : <span className="text-xs text-slate-500">Fechado</span>}
          </div>
        ))}
      </div>
      <Label className="block mt-5 mb-1.5 text-xs text-slate-400">Mensagem fora do horário</Label>
      <Textarea data-testid="hours-message" rows={3} value={value.message} onChange={(e) => onChange({ ...value, message: e.target.value })} className="bg-[#1A2130] border-white/[0.08]" />
      <p className="text-[11px] text-slate-500 mt-2">Fuso horário: Brasília (America/Sao_Paulo)</p>
    </Card>
  );
}

function CallsCard({ value, onChange }) {
  return (
    <Card testId="settings-calls" icon={PhoneOff} title="Bloquear ligações"
      desc="Recusa chamadas de voz e vídeo e envia um aviso ao cliente (no máximo 1 vez a cada 10 min)."
      toggle={<Switch data-testid="calls-toggle" checked={value.block} onCheckedChange={(v) => onChange({ ...value, block: v })} />}>
      <Label className="block mb-1.5 text-xs text-slate-400">Mensagem enviada a quem ligar</Label>
      <Textarea data-testid="calls-message" rows={3} value={value.message} onChange={(e) => onChange({ ...value, message: e.target.value })} className="bg-[#1A2130] border-white/[0.08]" />
    </Card>
  );
}

export default function Settings() {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api.get("/settings").then((r) => setS(r.data)); }, []);

  const save = async () => {
    if (!s.business_hours.message.trim() || !s.calls.message.trim()) return toast.error("As mensagens automáticas não podem ficar vazias.");
    if (s.business_hours.days.some((d) => d.open && d.start >= d.end)) return toast.error("O horário de início precisa ser antes do fim.");
    setSaving(true);
    try {
      const r = await api.put("/settings", s);
      setS(r.data);
      toast.success("Configurações salvas");
    } catch { toast.error("Não foi possível salvar"); } finally { setSaving(false); }
  };

  if (!s) return <div className="p-10 text-slate-400 text-sm">Carregando…</div>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-6 sm:px-10 py-10">
        <div className="flex items-end justify-between flex-wrap gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Automação</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Configurações</h1>
            <p className="text-sm text-slate-400 mt-2">Regras que valem para toda a equipe.</p>
          </div>
          <Button data-testid="settings-save-btn" onClick={save} disabled={saving} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Salvar
          </Button>
        </div>
        <div className="mt-8 space-y-6">
          <DistributionCard value={s.distribution} onChange={(distribution) => setS({ ...s, distribution })} />
          <HoursCard value={s.business_hours} onChange={(business_hours) => setS({ ...s, business_hours })} />
          <CallsCard value={s.calls} onChange={(calls) => setS({ ...s, calls })} />
        </div>
      </div>
    </div>
  );
}
