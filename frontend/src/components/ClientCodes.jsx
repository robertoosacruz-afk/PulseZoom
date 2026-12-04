import { useState } from "react";
import { KeyRound, Plus, Copy, Loader2, Terminal, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { fmtDate } from "@/components/VersionCard";

const TONE = { ok: "text-emerald-300 border-emerald-500/30 bg-emerald-500/10", warn: "text-amber-300 border-amber-500/30 bg-amber-500/10", fail: "text-rose-300 border-rose-500/30 bg-rose-500/10" };
const VERDICT = { ok: "Servidor aprovado", warn: "Aprovado com avisos", fail: "Servidor reprovado" };
const STAGE = { running: "Instalando", failed: "Falhou", done: "Instalado" };
const STAGE_TONE = { running: "warn", failed: "fail", done: "ok" };
const copy = (t, msg) => navigator.clipboard.writeText(t).then(() => toast.success(msg));

const CommandRow = ({ label, icon: Icon, command, testId }) => (
  <div>
    <p className="text-[11px] text-slate-500 mb-1 flex items-center gap-1"><Icon className="h-3 w-3" /> {label}</p>
    <div className="flex gap-2">
      <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded-lg bg-[#0A0D14] border border-white/[0.06] px-3 py-2 text-[11px] text-emerald-200 font-mono">{command}</code>
      <Button data-testid={testId} size="sm" onClick={() => copy(command, "Comando copiado")} className="h-auto bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Copy className="h-3.5 w-3.5" /></Button>
    </div>
  </div>
);

function Precheck({ p }) {
  if (!p) return <p className="text-xs text-slate-500">Servidor ainda não verificado. Envie o comando de verificação ao cliente.</p>;
  return (
    <div data-testid="precheck-result">
      <p className={`inline-flex text-xs font-semibold px-2 py-0.5 rounded border ${TONE[p.overall]}`}>{VERDICT[p.overall]}</p>
      <span className="text-[11px] text-slate-500 ml-2">{fmtDate(p.at)}{p.ip ? ` · IP ${p.ip}` : ""}</span>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {p.checks.map((c) => (
          <span key={c.key} title={c.tip || ""} className={`text-[11px] px-2 py-0.5 rounded border ${TONE[c.status]}`}>{c.label}: {c.value}</span>
        ))}
      </div>
      {p.checks.filter((c) => c.tip && c.status !== "ok").map((c) => <p key={c.key} className="text-[11px] text-slate-400 mt-1">• {c.label}: {c.tip}</p>)}
    </div>
  );
}

function CodeCard({ c, onChange }) {
  const [busy, setBusy] = useState(false);
  const toggle = async (active) => {
    setBusy(true);
    try { await api.patch(`/releases/admin/codes/${c.id}`, { active }); toast.success(active ? "Código reativado" : "Código desativado"); onChange(); }
    catch { toast.error("Não foi possível alterar"); } finally { setBusy(false); }
  };
  const st = c.install_status;
  return (
    <div data-testid={`code-card-${c.id}`} className={`rounded-xl border p-4 space-y-3 ${c.active ? "border-white/[0.08] bg-[#0A0D14]/50" : "border-rose-500/20 bg-rose-500/[0.03] opacity-80"}`}>
      <div className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <p className="font-semibold">{c.name}</p>
          <p className="font-mono text-xs text-slate-400 mt-0.5">{c.code}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Criado {fmtDate(c.created_at)}{c.last_used_at ? ` · último uso ${fmtDate(c.last_used_at)}` : ""}{c.domain ? ` · ${c.domain.replace(/^https?:\/\//, "")}` : ""}</p>
        </div>
        {st && <span data-testid={`code-status-${c.id}`} title={st.stage} className={`text-[11px] px-2 py-0.5 rounded border ${TONE[STAGE_TONE[st.status]]}`}>{STAGE[st.status]}{st.status !== "done" ? `: ${st.stage}` : ""}</span>}
        <label className="flex items-center gap-2 text-xs text-slate-300">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : c.active ? "Ativo" : "Desativado"}
          <Switch data-testid={`code-toggle-${c.id}`} checked={c.active} disabled={busy} onCheckedChange={toggle} />
        </label>
      </div>
      {c.active && (
        <>
          <CommandRow label="1. Testar a VPS (opcional, antes de instalar)" icon={ShieldCheck} command={c.check_command} testId={`copy-check-${c.id}`} />
          <CommandRow label="2. Instalar" icon={Terminal} command={c.install_command} testId={`copy-install-${c.id}`} />
        </>
      )}
      <Precheck p={c.precheck} />
    </div>
  );
}

// One installation code per client: installs, VPS checks and updates only work while the code is active.
export function ClientCodes({ codes, onChange }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await api.post("/releases/admin/codes", { name }); setName(""); toast.success("Código criado"); onChange(); }
    catch (err) { toast.error(err.response?.data?.detail || "Não foi possível criar"); } finally { setBusy(false); }
  };
  return (
    <section data-testid="client-codes" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <h2 className="text-base font-semibold flex items-center gap-2"><KeyRound className="h-4 w-4 text-emerald-400" /> Códigos de instalação</h2>
      <p className="text-xs text-slate-400 mt-1">Crie um código para cada cliente. Desativado, o código não instala, não verifica e não recebe atualizações. O sistema já instalado continua funcionando.</p>
      <form onSubmit={create} className="mt-4 flex gap-2">
        <Input data-testid="new-code-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Nome do cliente (ex.: Loja TV Centro)" className="h-10 bg-[#1A2130] border-white/[0.08]" />
        <Button data-testid="new-code-submit" type="submit" disabled={busy || !name.trim()} className="h-10 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Plus className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Criar código</span></>}
        </Button>
      </form>
      <div className="mt-4 space-y-3">
        {codes.length === 0 && <p data-testid="codes-empty" className="text-sm text-slate-500 text-center py-6">Nenhum código ainda. Crie o primeiro com o nome do cliente.</p>}
        {codes.map((c) => <CodeCard key={c.id} c={c} onChange={onChange} />)}
      </div>
    </section>
  );
}
