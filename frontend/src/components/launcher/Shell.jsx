import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { Home, LayoutGrid, MonitorSmartphone, Users, Bell, ScrollText, Coins, Wallet, RefreshCw, Settings2, Download, KeyRound, ListVideo, Moon, Sun, Tv, LogOut, ArrowLeft } from "lucide-react";
import { Switch } from "@/components/ui/switch";

export const NAV = [
  [null, [["home", "Página inicial", Home], ["launcher", "Gerenciar launcher", LayoutGrid], ["devices", "Gerenciar clientes/dispositivos", MonitorSmartphone],
    ["resellers", "Gerenciar revendas", Users], ["notifications", "Notificações", Bell]]],
  ["Logs", [["logs", "Logs gerais", ScrollText], ["credit_in", "Créditos recebidos", Coins], ["credit_out", "Créditos enviados", Wallet], ["recharge", "Recargas feitas", RefreshCw]]],
  ["Sistema", [["settings", "Configurações", Settings2], ["download", "Baixar Launcher", Download], ["password", "Senha padrão", KeyRound], ["videos", "Vídeos tutoriais", ListVideo]]],
];

const THEME_KEY = "pz_lb_theme";

// Theme lives on <html> so dialogs (rendered outside the panel) follow it too.
export function useLbTheme() {
  const [light, setLight] = useState(() => localStorage.getItem(THEME_KEY) === "light");
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add("lb-on");
    el.classList.toggle("lb-light", light);
    localStorage.setItem(THEME_KEY, light ? "light" : "dark");
    return () => el.classList.remove("lb-on", "lb-light");
  }, [light]);
  return [light, setLight];
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div><h1 data-testid="lb-page-title" className="text-2xl sm:text-3xl font-extrabold tracking-tight">{title}</h1>{sub && <p className="text-sm text-[var(--lb-muted)] mt-1">{sub}</p>}</div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

function Sidebar({ page, setPage, light, setLight, open }) {
  const cur = page.split(":")[0];
  return (
    <nav data-testid="lb-sidebar" className={`${open ? "block" : "hidden"} lg:block w-full lg:w-64 shrink-0 space-y-1 lg:sticky lg:top-24 self-start`}>
      {NAV.map(([group, items]) => (
        <div key={group || "main"} className="space-y-1">
          {group && <p className="pt-4 pb-1 px-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--lb-muted)]">{group}</p>}
          {items.map(([k, label, Icon]) => (
            <button key={k} data-testid={`lb-nav-${k}`} onClick={() => setPage(k)}
              className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-left transition-colors ${cur === k ? "bg-[var(--lb-accent)] text-[#05202a] font-semibold" : "text-[var(--lb-muted)] hover:bg-[var(--lb-hover)] hover:text-[var(--lb-text)]"}`}>
              <Icon className="h-4 w-4 shrink-0" /><span className="flex-1 truncate">{label}</span>
            </button>))}
        </div>))}
      <label data-testid="lb-theme-toggle" className="mt-3 flex items-center gap-2.5 px-2.5 py-2 text-sm text-[var(--lb-muted)] cursor-pointer">
        {light ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}<span className="flex-1">Tema escuro</span>
        <Switch data-testid="lb-theme-switch" checked={!light} onCheckedChange={(v) => setLight(!v)} />
      </label>
    </nav>
  );
}

export function LauncherShell({ me, page, setPage, view, setView, onLogout, onBack, children }) {
  const [light, setLight] = useLbTheme();
  const [menu, setMenu] = useState(false);
  const pick = (p) => { setMenu(false); setPage(p); };
  return (
    <div data-testid="lb-shell" className="lb-root min-h-screen bg-[var(--lb-bg)] text-[var(--lb-text)]">
      <header className="sticky top-0 z-30 border-b border-[var(--lb-line)] bg-[var(--lb-bg)]/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-3">
          <button data-testid="lb-menu-toggle" onClick={() => { setView("panel"); setMenu(!menu); }} className="lg:hidden p-2 rounded-lg text-[var(--lb-muted)] hover:bg-[var(--lb-hover)]" title="Menu"><Menu className="h-5 w-5" /></button>
          {onBack && <button data-testid="lb-back" onClick={onBack} title="Voltar ao Pulse Zoom" className="p-2 rounded-lg text-[var(--lb-muted)] hover:bg-[var(--lb-hover)]"><ArrowLeft className="h-4 w-4" /></button>}
          <span className="h-9 w-9 rounded-xl bg-[var(--lb-accent)] text-[#05202a] grid place-items-center"><Tv className="h-5 w-5" /></span>
          <div className="min-w-0 hidden sm:block"><p data-testid="lb-brand" className="font-extrabold leading-tight truncate">{me.branding?.name || "Minha Launcher"}</p>
            {me.kind !== "root" && <p className="text-[11px] text-[var(--lb-muted)] truncate">Revenda {me.name}</p>}</div>
          <div className="flex-1" />
          <div className="flex rounded-full border border-[var(--lb-line)] bg-[var(--lb-card)] p-1">
            {[["panel", "Painel", LayoutGrid], ["tv", "Tela da TV Box", Tv]].map(([k, l, I]) => (
              <button key={k} data-testid={`lb-view-${k}`} onClick={() => setView(k)}
                className={`rounded-full px-2.5 sm:px-4 py-1.5 text-sm font-semibold inline-flex items-center gap-1.5 transition-colors ${view === k ? "bg-[var(--lb-accent)] text-[#05202a]" : "text-[var(--lb-muted)] hover:text-[var(--lb-text)]"}`}><I className="h-4 w-4" /><span className="hidden sm:inline">{l}</span></button>))}
          </div>
          <div className="flex-1" />
          {onLogout && <button data-testid="lb-logout" onClick={onLogout} title="Sair" className="p-2 rounded-lg text-[var(--lb-muted)] hover:text-rose-400"><LogOut className="h-5 w-5" /></button>}
        </div>
      </header>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
        {view === "panel" && <Sidebar page={page} setPage={pick} light={light} setLight={setLight} open={menu} />}
        <main className={`flex-1 min-w-0 ${menu ? "hidden lg:block" : ""}`}>{children}</main>
      </div>
      <Footer brand={me.branding?.name || "Pulse Zoom Launcher"} company={me.company_id} />
    </div>
  );
}

function Footer({ brand, company }) {
  const [terms, setTerms] = useState(null);
  const open = () => fetch(`${process.env.REACT_APP_BACKEND_URL}/api/launcher/${company}/terms`).then((r) => r.json()).then((d) => setTerms(d.terms || "Termos de uso ainda não cadastrados.")).catch(() => {});
  return (
    <footer data-testid="lb-footer" className="max-w-7xl mx-auto px-4 sm:px-6 py-6 text-xs text-[var(--lb-muted)] flex flex-wrap gap-3 justify-between border-t border-[var(--lb-line)]">
      <span>© {new Date().getFullYear()} {brand}</span>
      <button data-testid="lb-terms-open" onClick={open} className="hover:text-[var(--lb-text)] underline">Termos de uso</button>
      {terms !== null && (
        <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" onClick={() => setTerms(null)}>
          <div data-testid="lb-terms" className="max-w-2xl max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--lb-card)] border border-[var(--lb-line)] p-5 text-sm text-[var(--lb-text)] whitespace-pre-line" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-2">Termos de uso</h3>{terms}
            <div className="mt-4 text-right"><button data-testid="lb-terms-close" onClick={() => setTerms(null)} className="rounded-md bg-[var(--lb-accent)] text-[#05202a] px-4 py-1.5 font-semibold">Fechar</button></div></div>
        </div>)}
    </footer>
  );
}

export function TvPreview({ company }) {
  const [code, setCode] = useState("");
  const [shown, setShown] = useState("");
  const src = `${window.location.origin}/tv/${company}${shown ? `?code=${encodeURIComponent(shown)}` : ""}`;
  return (
    <div data-testid="lb-tv-preview" className="space-y-3">
      <PageHead title="Tela da TV Box" sub="É assim que a TV mostra a launcher. Digite o ID de um cliente para ver a tela dele." />
      <form onSubmit={(e) => { e.preventDefault(); setShown(code.trim()); }} className="flex gap-2 max-w-md">
        <input data-testid="lb-tv-preview-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ID do dispositivo (opcional)"
          className="h-10 flex-1 rounded-lg bg-[var(--lb-input)] border border-[var(--lb-line)] px-3 text-sm outline-none focus:border-[var(--lb-accent)]" />
        <button data-testid="lb-tv-preview-open" className="h-10 px-4 rounded-lg bg-[var(--lb-accent)] text-[#05202a] text-sm font-semibold">Abrir</button>
      </form>
      <div className="aspect-video w-full rounded-2xl overflow-hidden border border-[var(--lb-line)] bg-black"><iframe key={src} title="Tela da TV" src={src} className="w-full h-full" /></div>
    </div>
  );
}
