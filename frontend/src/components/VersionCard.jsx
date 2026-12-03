import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { PackageCheck, Sparkles } from "lucide-react";
import { api } from "@/lib/api";

export const fmtDate = (d) => (d ? dayjs(d).format("DD/MM/YYYY [às] HH:mm") : "—");

export const ReleaseNotes = ({ text, testId }) => (
  <div data-testid={testId} className="whitespace-pre-line text-sm text-slate-300 leading-relaxed">{text}</div>
);

// Admin of a self-hosted install: which version runs, since when, and what changed.
export function VersionCard() {
  const [v, setV] = useState(null);
  useEffect(() => { api.get("/system/version").then((r) => setV(r.data)).catch(() => {}); }, []);
  if (!v?.version) return null;
  return (
    <section data-testid="settings-version" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <div className="flex gap-3">
        <div className="h-9 w-9 rounded-lg bg-emerald-500/10 grid place-items-center shrink-0"><PackageCheck className="h-4 w-4 text-emerald-400" /></div>
        <div>
          <h2 className="text-base font-semibold">Versão do sistema</h2>
          <p className="text-xs text-slate-400 mt-0.5">O sistema se atualiza sozinho de madrugada quando sai uma versão nova.</p>
        </div>
      </div>
      <dl className="mt-5 grid sm:grid-cols-3 gap-3 text-sm">
        <Info label="Versão instalada" value={v.version} testId="version-current" />
        <Info label="Última atualização" value={fmtDate(v.updated_at)} testId="version-updated-at" />
        <Info label="Versão anterior" value={v.previous || "—"} testId="version-previous" />
      </dl>
      {v.latest && v.latest !== v.version && (
        <p data-testid="version-pending" className="mt-3 text-xs text-amber-300">Versão {v.latest} disponível: entra na próxima atualização automática.</p>
      )}
      {v.notes && (
        <div className="mt-5 rounded-xl border border-white/[0.06] bg-[#0A0D14]/60 p-4">
          <p className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5 mb-2"><Sparkles className="h-3.5 w-3.5" /> O que mudou nesta versão</p>
          <ReleaseNotes text={v.notes} testId="version-notes" />
        </div>
      )}
    </section>
  );
}

const Info = ({ label, value, testId }) => (
  <div className="rounded-lg bg-[#0A0D14]/60 border border-white/[0.05] px-3 py-2">
    <dt className="text-[11px] text-slate-500">{label}</dt>
    <dd data-testid={testId} className="font-mono text-slate-100 mt-0.5">{value}</dd>
  </div>
);
