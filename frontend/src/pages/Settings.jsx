import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Shuffle, Clock, PhoneOff, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { BackupCard } from "@/components/BackupCard";
import { BrandCard } from "@/components/BrandCard";
import { VersionCard } from "@/components/VersionCard";
import { useAuth } from "@/context/AuthContext";

const DAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const TIMES = [...Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`), "23:59"];

const TimeSelect = ({ value, onChange, testId }) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger data-testid={testId} className="h-8 w-24 bg-[#111622] border-white/[0.08] text-xs"><SelectValue /></SelectTrigger>
    <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-64">
      {(TIMES.includes(value) ? TIMES : [value, ...TIMES]).map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
    </SelectContent>
  </Select>
);

const Card = ({ icon: Icon, title, desc, toggle, children, testId }) => (
  <section data-testid={testId} className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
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
          <div key={d.day} data-testid={`day-row-${d.day}`} className="flex flex-wrap items-center gap-2 sm:gap-3 rounded-lg bg-[#0A0D14]/60 border border-white/[0.05] px-2 sm:px-3 py-2">
            <Switch data-testid={`day-open-${d.day}`} checked={d.open} onCheckedChange={(v) => setDay(d.day, { open: v })} />
            <span className="w-20 text-sm">{DAY_NAMES[d.day]}</span>
            {d.open ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <TimeSelect testId={`day-start-${d.day}`} value={d.start} onChange={(v) => setDay(d.day, { start: v })} />
                até
                <TimeSelect testId={`day-end-${d.day}`} value={d.end} onChange={(v) => setDay(d.day, { end: v })} />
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
  const { user } = useAuth();
  const [s, setS] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = () => { setLoadError(false); api.get("/settings").then((r) => setS(r.data)).catch(() => setLoadError(true)); };
  useEffect(load, []);

  const save = async () => {
    if (!s.business_hours.message.trim() || !s.calls.message.trim()) return toast.error("As mensagens automáticas não podem ficar vazias.");
    if (s.business_hours.days.some((d) => d.open && d.start >= d.end)) return toast.error("O horário de início precisa ser antes do fim.");
    setSaving(true);
    try {
      const r = await api.put("/settings", s);
      setS(r.data);
      toast.success("Configurações salvas");
    } catch (e) {
      const d = e.response?.data?.detail;
      toast.error(Array.isArray(d) ? d[0]?.msg?.replace("Value error, ", "") : "Não foi possível salvar");
    } finally { setSaving(false); }
  };

  if (loadError)
    return (
      <div className="p-10 text-sm text-slate-400" data-testid="settings-load-error">
        Não foi possível carregar as configurações.{" "}
        <button onClick={load} className="text-emerald-400 underline">Tentar de novo</button>
      </div>
    );

  if (!s) return <div className="p-10 text-slate-400 text-sm">Carregando…</div>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-3 sm:px-10 py-10">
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
          {user?.role === "admin" && <VersionCard />}
          {user?.role === "admin" && <BrandCard />}
          {user?.role === "admin" && <BackupCard />}
        </div>
      </div>
    </div>
  );
}
