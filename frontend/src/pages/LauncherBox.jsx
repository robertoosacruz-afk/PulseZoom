import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LbCtx, rootClient, Card } from "@/components/launcher/shared";
import { Catalog } from "@/components/launcher/Catalog";
import { Devices } from "@/components/launcher/Devices";
import { Resellers } from "@/components/launcher/Resellers";
import { Notifications, Logs, DownloadGuide } from "@/components/launcher/Extras";
import { LauncherShell, PageHead, TvPreview } from "@/components/launcher/Shell";
import { HomePage } from "@/components/launcher/Home";
import { SettingsPage } from "@/components/launcher/SettingsPage";

const CATALOG = [["layouts", "Meus layouts"], ["apps", "Meus aplicativos"], ["drawers", "Gavetas de aplicativos"], ["links", "Meus links"], ["banner", "Meus banners"],
  ["background", "Planos de fundo"], ["plans", "Planos valores"], ["themes", "Meus temas"]];
const LOGS = { logs: ["", "Logs gerais", "Tudo o que foi feito no painel (90 dias)"], credit_in: ["credit_in", "Créditos recebidos", "Créditos recebidos/recarregados (guardados por 1 ano)"],
  credit_out: ["credit_out", "Créditos enviados", "Créditos enviados para revendas"], recharge: ["recharge", "Recargas feitas", "Recargas de dispositivos"] };

function LauncherPage({ data, load }) {
  const [sec, setSec] = useState("layouts");
  return (
    <div>
      <PageHead title="Gerenciar launcher" sub="Layouts, aplicativos, banners, planos e temas que aparecem na TV Box" />
      <div className="flex flex-wrap gap-2 mb-4">{CATALOG.map(([k, l]) => (
        <button key={k} data-testid={`lb-cat-${k}`} onClick={() => setSec(k)}
          className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${sec === k ? "bg-[var(--lb-accent)] border-[var(--lb-accent)] text-[#05202a] font-semibold" : "border-[var(--lb-line)] text-[var(--lb-muted)] hover:text-[var(--lb-text)]"}`}>{l}</button>))}</div>
      <Catalog data={data} onChanged={load} section={sec} />
    </div>
  );
}

function Page({ page, me, s, data, load, setPage, reseller }) {
  const [base, sub] = page.split(":");
  if (base === "home") return <HomePage me={me} s={s} setPage={setPage} reseller={reseller} />;
  if (base === "launcher") return <LauncherPage data={data} load={load} />;
  if (base === "devices") return <><PageHead title="Gerenciar clientes / dispositivos" sub="Dispositivos usando a launcher · verde ativo, laranja expirando, vermelho expirado/bloqueado" />
    <Devices layouts={data.layouts} plans={data.plans} onChanged={load} /></>;
  if (base === "resellers") return <><PageHead title="Gerenciar revendas" sub="Cadastre revendedores, distribua créditos e acompanhe cada revenda" />
    <div className="grid sm:grid-cols-2 gap-3 mb-4">{[["ANUAL", s.balance?.annual, "créditos anuais no seu saldo"], ["2 ANOS", s.balance?.two_years, "créditos de 2 anos no seu saldo"]].map(([t, v, d]) => (
      <Card key={t}><p className="text-xs font-bold tracking-[0.14em] text-[var(--lb-muted)]">{t}</p><p className="text-3xl font-extrabold text-[var(--lb-accent)]">{v ?? 0}</p><p className="text-xs text-[var(--lb-muted)]">{d}</p></Card>))}</div>
    <Resellers me={me} onChanged={load} /></>;
  if (base === "notifications") return <><PageHead title="Notificações" sub="Mensagens que aparecem na tela da TV dos seus clientes" /><Notifications data={data} onChanged={load} /></>;
  if (LOGS[base]) { const [k, t, d] = LOGS[base]; return <><PageHead title={t} sub={d} /><Logs fixed={k} /></>; }
  if (base === "settings") return <SettingsPage me={me} initialTab={sub || "profile"} onSaved={load} />;
  if (base === "download") return <><PageHead title="Baixar Launcher" sub="Link, código do Downloader e guia de instalação na TV Box" /><DownloadGuide company={me.company_id} part="download" /></>;
  if (base === "password") return <><PageHead title="Senha padrão" sub="Consulta rápida da senha completa do dispositivo" /><DownloadGuide company={me.company_id} part="password" /></>;
  if (base === "videos") return <><PageHead title="Vídeos tutoriais" sub="Aprenda a usar a launcher e o painel" /><DownloadGuide company={me.company_id} part="videos" /></>;
  return null;
}

export function LauncherPanel({ client = rootClient, reseller, onLogout, onBack }) {
  const [page, setPage] = useState("home");
  const [view, setView] = useState("panel");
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
  const go = (p) => { setView("panel"); setPage(p); window.scrollTo({ top: 0 }); };
  if (!me) return <div className="min-h-screen bg-[#0B1220] p-8 text-slate-500 text-sm">Carregando…</div>;
  return (
    <LbCtx.Provider value={ctx}>
      <LauncherShell me={me} page={page} setPage={go} view={view} setView={setView} onLogout={onLogout} onBack={onBack}>
        {view === "tv" ? <TvPreview company={me.company_id} /> : <div key={page} className="lb-fade"><Page page={page} me={me} s={s} data={data} load={load} setPage={go} reseller={reseller} /></div>}
      </LauncherShell>
    </LbCtx.Provider>
  );
}

export default function LauncherBox() {
  const nav = useNavigate();
  return <LauncherPanel onBack={() => nav("/")} />;
}
