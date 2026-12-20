import { useState } from "react";
import dayjs from "dayjs";
import { Check, X, Loader2, AlertTriangle, Globe, ListChecks } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const TONE = { ok: "text-emerald-300 border-emerald-500/30 bg-emerald-500/10", warn: "text-amber-300 border-amber-500/30 bg-amber-500/10", fail: "text-rose-300 border-rose-500/30 bg-rose-500/10" };
export const STUCK_MIN = 15;
const minsAgo = (at) => dayjs().diff(dayjs(at), "minute");
export const isLive = (st) => st?.status === "running" && minsAgo(st.at) < 120;

const StepIcon = ({ s, last, stuck }) => {
  if (s.status === "failed") return <X className="h-3.5 w-3.5 text-rose-300" />;
  if (s.status === "done" || !last) return <Check className="h-3.5 w-3.5 text-emerald-300" />;
  return stuck ? <AlertTriangle className="h-3.5 w-3.5 text-amber-300" /> : <Loader2 className="h-3.5 w-3.5 text-amber-300 animate-spin" />;
};

// Every installer step as it happens (the panel refreshes by itself), with a warning when it stops moving.
export function InstallProgress({ c }) {
  const log = c.install_log || [];
  if (!log.length) return null;
  const last = log[log.length - 1];
  const stuck = last.status === "running" && minsAgo(last.at) >= STUCK_MIN;
  return (
    <div data-testid={`install-progress-${c.id}`} className="rounded-lg border border-white/[0.06] bg-[#0A0D14]/60 p-3">
      <p className="text-[11px] text-slate-500 mb-2 flex items-center gap-1"><ListChecks className="h-3 w-3" /> Andamento da instalação {isLive(last) && !stuck && <span className="ml-1 text-amber-300">· ao vivo</span>}</p>
      <ol className="space-y-1">
        {log.map((s, i) => (
          <li key={`${s.at}-${i}`} data-testid={`install-step-${c.id}-${i}`} className="flex items-start gap-2 text-xs">
            <span className="mt-0.5"><StepIcon s={s} last={i === log.length - 1} stuck={stuck} /></span>
            <span className={`flex-1 ${s.status === "failed" ? "text-rose-300" : "text-slate-300"}`}>{s.stage}</span>
            <span className="text-[11px] text-slate-500 shrink-0">{dayjs(s.at).format("DD/MM HH:mm")}</span>
          </li>
        ))}
      </ol>
      {stuck && (
        <div data-testid={`install-stuck-${c.id}`} className={`mt-3 rounded-lg border px-3 py-2 text-xs ${TONE.warn}`}>
          <p className="font-semibold">Sem novidades há {minsAgo(last.at)} min: a instalação pode ter travado em "{last.stage}".</p>
          <p className="mt-1 text-amber-200/80">Peça ao cliente uma foto da tela da VPS. Se a janela fechou, ele pode acompanhar com <code className="font-mono">tail -f /var/log/pulsezoom-instalacao.log</code> ou rodar o comando de instalação de novo (continua de onde parou).</p>
        </div>
      )}
      {last.status === "failed" && last.detail && (
        <details data-testid={`install-error-detail-${c.id}`} className="mt-2" open>
          <summary className="cursor-pointer text-[11px] text-rose-300">Últimas linhas do erro na VPS</summary>
          <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-black/40 p-2 text-[10px] leading-snug text-slate-300 whitespace-pre-wrap break-all">{last.detail}</pre>
        </details>
      )}
      {last.status === "failed" && <p data-testid={`install-failed-${c.id}`} className="mt-2 text-[11px] text-rose-300/90">Peça ao cliente uma foto do erro na tela. Depois de corrigir, basta rodar o comando de instalação de novo.</p>}
    </div>
  );
}

function DomainResult({ r, testId }) {
  return (
    <div data-testid={testId} className={`rounded-lg border px-3 py-2 text-xs ${TONE[r.status]}`}>
      <p className="font-semibold">{r.title}</p>
      {r.tips.map((t) => <p key={t} className="mt-1 opacity-90">• {t}</p>)}
      {r.record && r.status !== "ok" && <p className="mt-2 font-mono text-[11px] opacity-90">Registro: Tipo {r.record.type} · Nome {r.record.name} · Valor {r.record.value}</p>}
      <p className="mt-1 text-[10px] opacity-60">{r.source === "instalador" ? "Testado pelo instalador" : "Testado no painel"} · {dayjs(r.at).format("DD/MM HH:mm")}</p>
    </div>
  );
}

// Before installing: does the client's domain already point to the VPS? Plain-language fix when it doesn't.
export function DomainCheck({ c }) {
  const [domain, setDomain] = useState(c.domain_check?.domain || (c.domain || "").replace(/^https?:\/\//, ""));
  const [ip, setIp] = useState(c.domain_check?.server_ip || c.precheck?.ip || "");
  const [res, setRes] = useState(c.domain_check || null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { setRes((await api.post(`/releases/admin/codes/${c.id}/domain-check`, { domain, ip })).data); }
    catch { toast.error("Não foi possível testar o domínio"); } finally { setBusy(false); }
  };
  const shown = res && res.at >= (c.domain_check?.at || "") ? res : c.domain_check;
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-slate-500 flex items-center gap-1"><Globe className="h-3 w-3" /> Testar o domínio (antes de instalar)</p>
      <div className="flex flex-wrap gap-2">
        <Input data-testid={`domain-input-${c.id}`} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="atendimento.suaempresa.com.br" className="h-9 flex-1 min-w-[180px] bg-[#1A2130] border-white/[0.08] text-xs" />
        <Input data-testid={`domain-ip-${c.id}`} value={ip} onChange={(e) => setIp(e.target.value)} placeholder="IP da VPS" className="h-9 w-36 bg-[#1A2130] border-white/[0.08] text-xs font-mono" />
        <Button data-testid={`domain-test-${c.id}`} size="sm" disabled={busy || !domain.trim()} onClick={run} className="h-9 bg-sky-500 hover:bg-sky-400 text-sky-950 font-semibold">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Testar domínio"}
        </Button>
      </div>
      {shown && <DomainResult r={shown} testId={`domain-result-${c.id}`} />}
    </div>
  );
}
