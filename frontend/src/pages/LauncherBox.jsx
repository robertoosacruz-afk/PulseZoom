import { useCallback, useEffect, useState } from "react";
import { Tv, Home, LayoutGrid, MonitorSmartphone, Users, ScrollText, Copy } from "lucide-react";
import { toast } from "sonner";
import { api, API } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { ItemsSection } from "@/components/launcher/ItemsSection";
import { LayoutsSection } from "@/components/launcher/LayoutsSection";
import { DevicesSection } from "@/components/launcher/DevicesSection";
import { ResellersSection, LogsSection } from "@/components/launcher/ResellersSection";

const TABS = [["home", "Página inicial", Home], ["launcher", "Gerenciar launcher", LayoutGrid], ["devices", "Dispositivos/clientes", MonitorSmartphone],
  ["resellers", "Revendas e créditos", Users], ["logs", "Logs", ScrollText]];

const Stat = ({ label, value, testId, tone = "text-emerald-300" }) => (
  <div className="rounded-xl border border-white/[0.07] bg-[#0A0D14] p-3"><p className="text-[11px] text-slate-500">{label}</p><p data-testid={testId} className={`text-2xl font-extrabold tabular-nums ${tone}`}>{value ?? "—"}</p></div>
);

function HomeTab({ s }) {
  const url = `${API}/launcher/${s.company_id}/device/{CODIGO}`;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4">
        <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold mb-2">Seus créditos</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Stat label="Anual" value={s.wallet?.annual} testId="lb-credits-annual" /><Stat label="2 anos" value={s.wallet?.two_years} testId="lb-credits-2y" />
          <Stat label="Layouts" value={s.layouts} testId="lb-stat-layouts" tone="text-slate-100" /><Stat label="Aplicativos" value={s.apps} testId="lb-stat-apps" tone="text-slate-100" />
        </div>
      </div>
      <div className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4">
        <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold mb-2">Dados</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Stat label="Clientes" value={s.devices} testId="lb-stat-devices" tone="text-slate-100" /><Stat label="Ativos" value={s.active} testId="lb-stat-active" />
          <Stat label="Expirando (7 dias)" value={s.expiring} testId="lb-stat-expiring" tone="text-amber-300" /><Stat label="Vencidos" value={s.expired} testId="lb-stat-expired" tone="text-rose-300" />
          <Stat label="Revendas" value={s.resellers} testId="lb-stat-resellers" tone="text-slate-100" />
        </div>
      </div>
      <div data-testid="lb-device-url" className="rounded-2xl border border-dashed border-sky-400/30 bg-sky-400/[0.04] p-4 text-xs space-y-1.5">
        <p className="text-sm font-semibold text-sky-200">Endereço para o aplicativo da TV Box</p>
        <p className="text-slate-400">O aplicativo consulta este endereço trocando {"{CODIGO}"} pelo código/MAC do aparelho. Recebe a tela (logo, fundo, banners e apps) ou o aviso de vencido/bloqueado.</p>
        <div className="flex gap-2 items-center"><code className="flex-1 truncate rounded bg-black/30 px-2 py-1.5 text-sky-100">{url}</code>
          <button data-testid="lb-device-url-copy" onClick={() => { navigator.clipboard.writeText(url); toast.success("Endereço copiado"); }} className="p-1.5 text-slate-400 hover:text-sky-200"><Copy className="h-4 w-4" /></button></div>
      </div>
    </div>
  );
}

export default function LauncherBox() {
  const { user } = useAuth();
  const [tab, setTab] = useState("home");
  const [s, setS] = useState({});
  const [data, setData] = useState({ items: [], layouts: [], devices: [], resellers: [], clients: [] });
  const load = useCallback(async () => {
    const [sum, items, layouts, devices, resellers] = await Promise.all(["summary", "items", "layouts", "devices", "resellers"].map((p) => api.get(`/launcher/${p}`).then((r) => r.data).catch(() => (p === "summary" ? {} : []))));
    setS(sum);
    setData((d) => ({ ...d, items, layouts, devices, resellers }));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (tab === "devices" && !data.clients.length) api.get("/gestao/clients").then((r) => setData((d) => ({ ...d, clients: r.data.map((c) => ({ id: c.id, name: c.name })) }))).catch(() => {});
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const company = s.company_id;
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-5">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold">TV Box</p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight flex items-center gap-3"><Tv className="h-8 w-8 text-emerald-400" /> Launcher Box</h1>
          <p className="text-sm text-slate-400 mt-1">Gerencie seus clientes, aplicativos, banners, fundos, layouts e créditos.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TABS.map(([k, label, Icon]) => (
            <button key={k} data-testid={`lb-tab-${k}`} onClick={() => setTab(k)}
              className={`px-3.5 py-1.5 rounded-full text-sm border inline-flex items-center gap-1.5 transition-colors ${tab === k ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
        {tab === "home" && <HomeTab s={s} />}
        {tab === "launcher" && company && (
          <div className="space-y-4">
            <LayoutsSection layouts={data.layouts} items={data.items} company={company} onChanged={load} />
            {["app", "banner", "background"].map((k) => <ItemsSection key={k} kind={k} items={data.items} company={company} onChanged={load} />)}
          </div>
        )}
        {tab === "devices" && <DevicesSection devices={data.devices} layouts={data.layouts} resellers={data.resellers} clients={data.clients} onChanged={load} />}
        {tab === "resellers" && <ResellersSection resellers={data.resellers} isAdmin={user?.role === "admin"} onChanged={load} />}
        {tab === "logs" && <LogsSection />}
      </div>
    </div>
  );
}
