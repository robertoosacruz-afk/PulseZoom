import { useCallback, useEffect, useMemo, useState } from "react";
import { Tv, Home, LayoutGrid, MonitorSmartphone, Users, ScrollText, Bell, Settings2, Download, LogOut, Copy } from "lucide-react";
import { toast } from "sonner";
import { LbCtx, rootClient, Card, fmtD } from "@/components/launcher/shared";
import { Catalog } from "@/components/launcher/Catalog";
import { Devices } from "@/components/launcher/Devices";
import { Resellers } from "@/components/launcher/Resellers";
import { Notifications, Logs, Settings, DownloadGuide } from "@/components/launcher/Extras";

const TABS = [["home", "Início", Home], ["launcher", "Layouts e apps", LayoutGrid], ["devices", "Clientes", MonitorSmartphone], ["resellers", "Revendas e créditos", Users],
  ["notifications", "Notificações", Bell], ["logs", "Logs", ScrollText], ["settings", "Configurações", Settings2], ["download", "Baixar launcher", Download]];

const Stat = ({ label, value, testId, tone = "text-emerald-300" }) => (
  <div className="rounded-xl border border-white/[0.07] bg-[#0A0D14] p-3"><p className="text-[11px] text-slate-500">{label}</p><p data-testid={testId} className={`text-2xl font-extrabold tabular-nums ${tone}`}>{value ?? "—"}</p></div>
);

function HomeTab({ s, company, reseller }) {
  const link = `${window.location.origin}/revenda-tv?empresa=${company}`;
  return (
    <div className="space-y-4">
      <Card>
        <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold mb-2">Créditos</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Stat label="ANUAL" value={s.balance?.annual} testId="lb-credits-annual" /><Stat label="2 ANOS" value={s.balance?.two_years} testId="lb-credits-2y" />
          <Stat label="Validade" value={s.balance?.credits_until ? fmtD(s.balance.credits_until) : "Sem validade"} testId="lb-credits-until" tone="text-slate-100 text-base" />
          <Stat label={`Layouts (limite ${s.limits?.layouts ?? "—"})`} value={s.layouts} testId="lb-stat-layouts" tone="text-slate-100" />
          <Stat label={`Apps (limite ${s.limits?.apps ?? "—"})`} value={s.apps} testId="lb-stat-apps" tone="text-slate-100" />
        </div>
      </Card>
      <Card>
        <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold mb-2">Clientes</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Stat label="Total" value={s.devices} testId="lb-stat-devices" tone="text-slate-100" /><Stat label="Ativos" value={s.active} testId="lb-stat-active" />
          <Stat label="Expirando (5 dias)" value={s.expiring} testId="lb-stat-expiring" tone="text-orange-300" /><Stat label="Expirados" value={s.expired} testId="lb-stat-expired" tone="text-rose-300" />
          <Stat label="Revendas" value={s.resellers} testId="lb-stat-resellers" tone="text-slate-100" />
        </div>
      </Card>
      {!reseller && <div data-testid="lb-reseller-link" className="rounded-2xl border border-dashed border-sky-400/30 bg-sky-400/[0.04] p-4 text-xs space-y-1.5">
        <p className="text-sm font-semibold text-sky-200">Painel das revendas</p>
        <p className="text-slate-400">Suas revendas entram com o login e a senha que você criar em "Revendas e créditos".</p>
        <div className="flex gap-2 items-center"><code className="flex-1 truncate rounded bg-black/30 px-2 py-1.5 text-sky-100">{link}</code>
          <button data-testid="lb-reseller-link-copy" onClick={() => { navigator.clipboard.writeText(link); toast.success("Link copiado"); }} className="p-1.5 text-slate-400 hover:text-sky-200"><Copy className="h-4 w-4" /></button></div>
      </div>}
    </div>
  );
}

export function LauncherPanel({ client = rootClient, reseller, onLogout }) {
  const [tab, setTab] = useState("home");
  const [me, setMe] = useState(null);
  const [s, setS] = useState({});
  const [data, setData] = useState({ items: [], layouts: [], themes: [], plans: [] });
  const load = useCallback(async () => {
    const get = (p, d) => client.get(p).then((r) => r.data).catch((e) => { if (e.response?.status === 401 && onLogout) onLogout(); return d; });
    const [m, sum, items, layouts, themes, plans] = await Promise.all([get("/me", null), get("/summary", {}), get("/items", []), get("/layouts", []), get("/themes", []), get("/plans", [])]);
    setMe(m); setS(sum); setData({ items, layouts, themes, plans });
  }, [client, onLogout]);
  useEffect(() => { load(); }, [load]);
  const ctx = useMemo(() => ({ client, company: me?.company_id }), [client, me?.company_id]);
  if (!me) return <div className="p-8 text-slate-500 text-sm">Carregando…</div>;
  return (
    <LbCtx.Provider value={ctx}>
      <div className="h-full overflow-y-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold">TV Box {reseller && `· Revenda ${me.name}`}</p>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight flex items-center gap-3"><Tv className="h-8 w-8 text-emerald-400" /> Launcher Box</h1>
              <p className="text-sm text-slate-400 mt-1">Monte a tela inicial das TV Boxes, controle vencimentos, créditos e revendas.</p>
            </div>
            {onLogout && <button data-testid="lb-logout" onClick={onLogout} className="text-slate-400 hover:text-rose-300 p-2" title="Sair"><LogOut className="h-5 w-5" /></button>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TABS.map(([k, label, Icon]) => (
              <button key={k} data-testid={`lb-tab-${k}`} onClick={() => setTab(k)}
                className={`px-3.5 py-1.5 rounded-full text-sm border inline-flex items-center gap-1.5 transition-colors ${tab === k ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
          {tab === "home" && <HomeTab s={s} company={me.company_id} reseller={reseller} />}
          {tab === "launcher" && <Catalog data={data} onChanged={load} />}
          {tab === "devices" && <Devices layouts={data.layouts} plans={data.plans} onChanged={load} />}
          {tab === "resellers" && <Resellers me={me} onChanged={load} />}
          {tab === "notifications" && <Notifications data={data} onChanged={load} />}
          {tab === "logs" && <Logs />}
          {tab === "settings" && <Settings me={me} />}
          {tab === "download" && <DownloadGuide company={me.company_id} />}
        </div>
      </div>
    </LbCtx.Provider>
  );
}

export default function LauncherBox() {
  return <LauncherPanel />;
}
