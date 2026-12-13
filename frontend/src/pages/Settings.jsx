import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Shuffle, Clock, PhoneOff, Save, Loader2, TriangleAlert, X, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { BackupCard } from "@/components/BackupCard";
import { BrandCard } from "@/components/BrandCard";
import { CompanyLogoCard } from "@/components/CompanyLogoCard";
import { VersionCard } from "@/components/VersionCard";
import { OutageReport } from "@/components/OutageReport";
import { GreetingCard, PixReplyCard, WaitAlertCard, GoalsCard } from "@/components/AttendSpeedCards";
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

function OutageTemplates({ value, onUse, onSaveAs, onRemove }) {
  const [name, setName] = useState("");
  return (
    <div className="mt-4">
      <Label className="block mb-1.5 text-xs text-slate-400">Avisos prontos: toque para ligar com o texto do modelo</Label>
      <div className="flex flex-wrap gap-2">
        {value.templates.map((t, i) => (
          <span key={`${t.name}-${i}`} className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-400/10 text-amber-200 text-xs">
            <button type="button" data-testid={`outage-template-${i}`} title={t.message} onClick={() => onUse(t)} className="pl-3 pr-2 py-1.5 hover:text-white">{t.name}</button>
            <button type="button" data-testid={`outage-template-remove-${i}`} onClick={() => onRemove(i)} title="Apagar modelo" className="pr-2.5 text-amber-300/60 hover:text-rose-300"><X className="h-3 w-3" /></button>
          </span>
        ))}
        {value.templates.length === 0 && <span className="text-xs text-slate-500">Nenhum modelo salvo.</span>}
      </div>
      <div className="mt-2 flex gap-2 max-w-md">
        <Input data-testid="outage-template-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Nome do modelo (ex.: Queda de servidor)" className="h-9 bg-[#1A2130] border-white/[0.08] text-xs" />
        <Button data-testid="outage-template-save" type="button" variant="outline" size="sm" disabled={!name.trim() || !value.message.trim() || value.templates.length >= 20}
          onClick={() => { onSaveAs(name.trim()); setName(""); }} className="h-9 bg-transparent border-white/[0.08] text-xs shrink-0">
          <Plus className="h-3.5 w-3.5 mr-1" /> Salvar texto atual como modelo
        </Button>
      </div>
    </div>
  );
}

function OutageCard({ value, onChange, onToggle, onPersist }) {
  return (
    <section data-testid="settings-outage" className={`border rounded-2xl p-4 sm:p-6 transition-colors ${value.enabled ? "bg-amber-400/[0.07] border-amber-400/40" : "bg-[#111622]/90 border-white/[0.08]"}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex gap-3">
          <div className="h-9 w-9 rounded-lg bg-amber-400/15 grid place-items-center shrink-0"><TriangleAlert className="h-4 w-4 text-amber-300" /></div>
          <div>
            <h2 className="text-base font-semibold">Aviso de problema no sistema</h2>
            <p className="text-xs text-slate-400 mt-0.5">Ligado, cada cliente que mandar mensagem recebe este aviso na hora, uma vez enquanto o aviso estiver ligado. Liga e desliga na hora, sem precisar salvar.</p>
          </div>
        </div>
        <Switch data-testid="outage-toggle" checked={value.enabled} onCheckedChange={(v) => onToggle(v)} />
      </div>
      {value.enabled && <p data-testid="outage-active" className="mt-4 text-xs font-semibold text-amber-300">Aviso LIGADO: os clientes estão recebendo a mensagem abaixo.</p>}
      <OutageTemplates value={value}
        onUse={(t) => onToggle(true, t.message)}
        onSaveAs={(name) => onPersist({ ...value, templates: [...value.templates, { name, message: value.message }] }, "Modelo salvo")}
        onRemove={(i) => onPersist({ ...value, templates: value.templates.filter((_, j) => j !== i) }, "Modelo apagado")} />
      <div className="mt-4">
        <Label className="block mb-1.5 text-xs text-slate-400">Mensagem enviada automaticamente</Label>
        <Textarea data-testid="outage-message" rows={4} maxLength={2000} value={value.message} onChange={(e) => onChange({ ...value, message: e.target.value })} className="bg-[#1A2130] border-white/[0.08]" />
      </div>
      <div className="mt-5 pt-4 border-t border-white/[0.06]">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold">Avisar quando normalizar</p>
            <p className="text-xs text-slate-400 mt-0.5">Ao desligar o aviso, quem recebeu a mensagem de problema recebe esta, um cliente por vez.</p>
          </div>
          <Switch data-testid="outage-back-toggle" checked={value.back_enabled} onCheckedChange={(v) => onChange({ ...value, back_enabled: v })} />
        </div>
        {value.back_enabled && (
          <Textarea data-testid="outage-back-message" rows={3} maxLength={2000} value={value.back_message} onChange={(e) => onChange({ ...value, back_message: e.target.value })}
            className="mt-3 bg-[#1A2130] border-white/[0.08]" />
        )}
      </div>
      <OutageReport refreshKey={`${value.enabled}${value.started_at}`} />
    </section>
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

  const persistOutage = async (outage, msg, tone = "success") => {
    const next = { ...s, outage };
    setS(next);
    try {
      const r = await api.put("/settings", next);
      setS(r.data);
      window.dispatchEvent(new Event("pz-settings"));
      toast[tone](msg);
    } catch { setS(s); toast.error("Não foi possível salvar o aviso"); }
  };
  const toggleOutage = (enabled, message = s.outage.message) => {
    if (enabled && !message.trim()) return toast.error("Escreva a mensagem do aviso antes de ligar.");
    if (!enabled && s.outage.back_enabled && !s.outage.back_message.trim()) return toast.error("Escreva a mensagem de sistema normalizado.");
    persistOutage({ ...s.outage, enabled, message }, enabled ? "Aviso de problema LIGADO" : s.outage.back_enabled ? "Aviso desligado: enviando \"sistema normalizado\" a quem recebeu" : "Aviso de problema desligado", enabled ? "warning" : "success");
  };

  const save = async () => {
    if (s.greeting.enabled && !s.greeting.message.trim()) return toast.error("Escreva a mensagem da saudação.");
    if (s.pix_reply.enabled && (!s.pix_reply.quick_reply_id || !s.pix_reply.keywords.trim())) return toast.error("Escolha a resposta rápida do PIX e as palavras que disparam.");
    if (!s.business_hours.message.trim() || !s.calls.message.trim() || !s.outage.message.trim() || !s.outage.back_message.trim()) return toast.error("As mensagens automáticas não podem ficar vazias.");
    if (s.business_hours.days.some((d) => d.open && d.start >= d.end)) return toast.error("O horário de início precisa ser antes do fim.");
    setSaving(true);
    try {
      const r = await api.put("/settings", s);
      setS(r.data);
      window.dispatchEvent(new Event("pz-settings"));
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
          <OutageCard value={s.outage} onChange={(outage) => setS({ ...s, outage })} onToggle={toggleOutage} onPersist={persistOutage} />
          <GreetingCard value={s.greeting} onChange={(greeting) => setS({ ...s, greeting })} />
          <PixReplyCard value={s.pix_reply} onChange={(pix_reply) => setS({ ...s, pix_reply })} />
          <WaitAlertCard value={s.wait_alert} onChange={(wait_alert) => setS({ ...s, wait_alert })} />
          <GoalsCard value={s.goals} limit={s.wait_alert.minutes} onChange={(goals) => setS({ ...s, goals })} />
          <DistributionCard value={s.distribution} onChange={(distribution) => setS({ ...s, distribution })} />
          <HoursCard value={s.business_hours} onChange={(business_hours) => setS({ ...s, business_hours })} />
          <CallsCard value={s.calls} onChange={(calls) => setS({ ...s, calls })} />
          {user?.role === "admin" && <VersionCard />}
          {user?.role === "admin" && user?.platform_owner !== false && <BrandCard />}
          {user?.role === "admin" && user?.platform_owner === false && <CompanyLogoCard />}
          {user?.role === "admin" && <BackupCard />}
        </div>
      </div>
    </div>
  );
}
