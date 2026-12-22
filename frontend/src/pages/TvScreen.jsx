import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";
import { QRCodeSVG } from "qrcode.react";
import { Wifi, Settings, Bell, Grid3x3, Trash2, RefreshCw, X, Folder, Download, ShieldCheck } from "lucide-react";
import { API } from "@/lib/api";

const bridge = () => window.PulseBox; // set by the Android app; absent in a normal browser
const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const SZ = { sm: "w-28 h-28", md: "w-36 h-36", lg: "w-44 h-44" };
const MAIN = { sm: "w-56 h-32", md: "w-72 h-40", lg: "w-80 h-48" };
const CLOCK = { sm: "text-2xl", md: "text-4xl", lg: "text-6xl" };

// Remote-control navigation: arrows move to the nearest focusable in that direction, OK clicks, Back closes.
function useSpatialNav(onBack) {
  useEffect(() => {
    const h = (e) => {
      const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (e.key === "Escape" || e.key === "Backspace" || e.keyCode === 4) { if (document.activeElement?.tagName !== "INPUT" || e.key === "Escape") { onBack?.(); } return; }
      if (!dir) return;
      if (document.activeElement?.tagName === "INPUT" && dir[1] === 0) return;
      const els = [...document.querySelectorAll("[data-tv]")].filter((el) => el.offsetParent);
      const cur = document.activeElement?.hasAttribute("data-tv") ? document.activeElement : null;
      if (!cur) { els[0]?.focus(); e.preventDefault(); return; }
      const a = cur.getBoundingClientRect(); const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      let best = null, bd = Infinity;
      for (const el of els) {
        if (el === cur) continue;
        const b = el.getBoundingClientRect(); const dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
        if (dx * dir[0] + dy * dir[1] <= 4) continue;
        if (dir[0] && (b.bottom <= a.top || b.top >= a.bottom)) continue; // left/right only moves along the same row
        const d = Math.abs(dir[0] ? dx : dy) + 2.5 * Math.abs(dir[0] ? dy : dx);
        if (d < bd) { bd = d; best = el; }
      }
      if (best) { best.focus(); best.scrollIntoView({ block: "nearest", inline: "nearest" }); }
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onBack]);
}

const Tile = ({ children, onClick, className = "", sel, testId, autoFocus }) => (
  <button data-tv data-testid={testId} autoFocus={autoFocus} onClick={onClick} style={{ "--sel": sel }}
    className={`rounded-2xl outline-none transition-transform duration-150 focus:scale-105 focus:ring-4 focus:ring-[var(--sel)] ${className}`}>{children}</button>
);

function Clock({ size, allow }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  const body = <><p className={`${CLOCK[size]} font-bold tabular-nums`}>{now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>
    <p className="text-sm opacity-70 capitalize">{now.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}</p></>;
  return allow ? <button data-tv data-testid="tv-clock" onClick={() => bridge()?.openDateSettings?.()} className="text-right outline-none focus:ring-4 rounded-lg px-2">{body}</button> : <div data-testid="tv-clock" className="text-right">{body}</div>;
}

// "missing" = not on the box yet, "update" = the panel has a newer APK, "ok" = ready to open.
function appStatus(app) {
  const b = bridge();
  if (!b || app.kind === "drawer" || app.kind === "link" || !app.package) return "ok";
  if (!b.isInstalled?.(app.package)) return app.apk || app.link ? "missing" : "ok";
  return (app.apk || app.link) && b.needsUpdate?.(app.package, app.version || "", app.version_code || 0) ? "update" : "ok";
}

function launch(app, setMsg) {
  const b = bridge();
  if (b) {
    if (app.package && appStatus(app) === "ok" && b.isInstalled?.(app.package)) return b.openApp(app.package);
    if (app.apk || app.link) return b.installApk(app.apk || app.link, app.package || "", !!app.uninstall_old);
    if (app.package) return b.openApp(app.package);
  }
  if (app.kind === "link" || app.link) return window.open(app.link || app.apk, "_blank");
  setMsg(`"${app.name}" abre no aplicativo da TV Box.`);
}

export function PayBox({ cfg, company, onPaid }) {
  const [pay, setPay] = useState(null);
  const [state, setState] = useState("");
  const gen = async () => {
    setState("Gerando…");
    try { setPay((await axios.post(`${API}/launcher/${company}/device/${cfg.code}/pay`)).data); setState(""); } catch (e) { setState(e.response?.data?.detail || "Não foi possível gerar o pagamento"); }
  };
  const check = async () => {
    if (!pay) return onPaid();
    setState("Conferindo…");
    const r = await axios.get(`${API}/launcher/${company}/device/${cfg.code}/pay/${pay.payment_id}`).catch(() => null);
    if (r?.data.status === "paid") { setState("Pagamento confirmado!"); onPaid(); } else setState("Pagamento ainda não confirmado. Tente de novo em alguns segundos.");
  };
  const px = cfg.pix_static;
  return (
    <div data-testid="tv-pay" className="flex flex-col items-center gap-3">
      {px && !pay && (
        <div data-testid="tv-pix-static" className="flex flex-col items-center gap-2 text-center">
          <div className="bg-white p-3 rounded-xl"><QRCodeSVG value={px.payload} size={cfg.can_pay ? 150 : 208} /></div>
          <p className="text-lg">Pix {brl(px.amount_cents)} · chave <b>{px.key}</b></p>
          <p className="text-sm opacity-75 max-w-xs">Depois de pagar, envie o comprovante{cfg.seller?.phone ? ` para ${cfg.seller.phone}` : " ao seu revendedor"}. A TV libera quando ele confirmar.</p>
        </div>)}
      {pay ? (pay.qr_base64 ? <img alt="QR Code Pix" src={`data:image/png;base64,${pay.qr_base64}`} className="w-56 h-56 bg-white p-2 rounded-xl" />
        : <div className="bg-white p-3 rounded-xl"><QRCodeSVG value={pay.qr_code || ""} size={208} /></div>)
        : cfg.can_pay && <Tile testId="tv-pay-generate" autoFocus sel="#10B981" onClick={gen} className="px-8 py-4 bg-emerald-500 text-emerald-950 font-bold text-xl">{px ? "Pix automático (libera na hora)" : `Pagar ${cfg.plan ? brl(cfg.plan.price_cents) : ""} com Pix`}</Tile>}
      <Tile testId="tv-reload" sel="#38BDF8" onClick={check} className="px-10 py-4 bg-sky-500 text-sky-950 font-extrabold text-2xl inline-flex items-center gap-2"><RefreshCw className="h-6 w-6" /> RECARREGAR</Tile>
      {state && <p data-testid="tv-pay-state" className="text-lg opacity-80">{state}</p>}
    </div>
  );
}

function Info({ cfg, company, title, onPaid, onClose }) {
  const hour = new Date().getHours();
  const hi = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  return (
    <div data-testid={`tv-screen-${cfg.status}`} className="fixed inset-0 z-30 bg-[#05070B]/95 flex items-center justify-center p-10">
      <div className="max-w-4xl w-full grid md:grid-cols-2 gap-10 items-center">
        <div className="space-y-3 text-xl">
          <p className="text-4xl font-extrabold">{hi}{cfg.name ? `, ${cfg.name.split(" ")[0]}` : ""}!</p>
          <p className="text-2xl text-amber-300 font-semibold">{title}</p>
          <p>Dispositivo: <b data-testid="tv-code" className="tracking-widest">{cfg.code}</b></p>
          <p>Validade: <b>{fmt(cfg.expires_at)}</b></p>
          {cfg.plan && <p>Plano: <b>{cfg.plan.name}</b> · {brl(cfg.plan.price_cents)}</p>}
          {cfg.seller?.name && <p>Revendedor: <b>{cfg.seller.name}</b></p>}
          {cfg.seller?.phone && <p>WhatsApp: <b>{cfg.seller.phone}</b></p>}
          {cfg.seller?.pix && <p>Pix: <b>{cfg.seller.pix}</b></p>}
          {cfg.seller?.hours && <p className="text-base opacity-70">Atendimento: {cfg.seller.hours}</p>}
        </div>
        <div className="flex flex-col items-center gap-4">
          <PayBox cfg={cfg} company={company} onPaid={onPaid} />
          {onClose && <Tile testId="tv-info-close" sel="#94A3B8" onClick={onClose} className="px-6 py-3 bg-white/10 text-lg">Voltar</Tile>}
        </div>
      </div>
    </div>
  );
}

// The browser keeps one generated ID (no letter O) so the code is the same after closing; the Android app has its own.
function deviceCode() {
  let c = localStorage.getItem("pz_tv_code");
  if (!c) {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
    c = Array.from(crypto.getRandomValues(new Uint8Array(9)), (n) => abc[n % abc.length]).join("");
    localStorage.setItem("pz_tv_code", c);
  }
  return c;
}

// Blue activation screen: big device code + QR, shown also with no internet / panel down; gone only after activation.
function BlueScreen({ code, brand, trial, offline, onRetry, company }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const test = async () => {
    setBusy(true);
    try { await axios.post(`${API}/launcher/${company}/device/${code}/trial`); setNote("Teste liberado! Abrindo a launcher…"); onRetry(); }
    catch (e) { setNote(e.response?.data?.detail || "Não foi possível liberar o teste agora."); } finally { setBusy(false); }
  };
  return (
    <div data-testid="tv-screen-unknown" className="relative h-screen overflow-hidden bg-[#0B3D91] text-white grid place-items-center text-center p-8">
      <div className="absolute left-8 top-6 flex items-center gap-3">
        {brand?.logo ? <img data-testid="tv-blue-logo" src={brand.logo} alt="" className="h-14 object-contain" /> : <span className="text-2xl font-extrabold">{brand?.name || "Pulse Zoom Launcher"}</span>}
      </div>
      <div className="space-y-5 max-w-4xl">
        <p className="text-4xl font-extrabold leading-tight">Launcher bloqueada — seu dispositivo ainda não foi ativado.</p>
        <p className="text-xl opacity-85">A launcher gerou o código abaixo. Informe esse código no painel para desbloquear este aparelho.</p>
        <div className="inline-block rounded-3xl border-4 border-sky-300 bg-black/25 px-12 py-5">
          <p className="text-sm font-bold tracking-[0.25em] opacity-80">CÓDIGO DO DISPOSITIVO</p>
          <p data-testid="tv-code" className="text-7xl sm:text-8xl font-black tracking-[0.12em] text-sky-300 font-mono">{code}</p>
        </div>
        <div><div className="bg-white p-3 rounded-2xl inline-block"><QRCodeSVG value={code} size={190} /></div></div>
        {offline && <p data-testid="tv-offline" className="inline-block rounded-xl bg-amber-400 px-5 py-2 text-lg font-bold text-amber-950">Sem conexão com o painel — verifique o Wi-Fi</p>}
        {note && <p data-testid="tv-trial-note" className="text-xl font-semibold">{note}</p>}
        <div className="flex flex-wrap justify-center gap-4">
          {trial?.available && !offline && <Tile testId="tv-trial" autoFocus sel="#FACC15" onClick={busy ? undefined : test} className="px-8 py-3 bg-amber-400 text-amber-950 text-xl font-bold">Liberar teste ({trial.hours} h)</Tile>}
          <Tile testId="tv-retry" autoFocus={!trial?.available || offline} sel="#7DD3FC" onClick={onRetry} className="px-8 py-3 bg-white text-[#0B3D91] text-xl font-bold">Tentar novamente</Tile>
          {bridge() && <Tile testId="tv-blue-wifi" sel="#7DD3FC" onClick={() => bridge().openWifi?.()} className="px-8 py-3 bg-white/15 text-xl font-bold">Wi-Fi</Tile>}
        </div>
      </div>
    </div>
  );
}

export default function TvScreen() {
  const { company } = useParams();
  const qs = new URLSearchParams(window.location.search);
  const [code] = useState(() => bridge()?.getDeviceId?.() || qs.get("code")?.toUpperCase() || deviceCode());
  const [cfg, setCfg] = useState(() => { try { return JSON.parse(localStorage.getItem(`pz_tv_cfg_${code}`) || "null"); } catch { return null; } });
  const [offline, setOffline] = useState(false);
  const [tried1, setTried1] = useState(false);
  const [overlay, setOverlay] = useState(null);
  const [msg, setMsg] = useState("");
  const [bi, setBi] = useState(0);
  const lastReload = useRef(null);
  const [, setTick] = useState(0);
  const queue = useRef([]);
  const reported = useRef(0);
  const tried = useRef({});
  const load = useCallback(async () => {
    if (!code) return;
    const r = await axios.get(`${API}/launcher/${company}/device/${code}`, { timeout: 15000 }).catch(() => null);
    setOffline(!r); setTried1(true);
    if (!r) return;
    if (r.data.status !== "unknown") localStorage.setItem(`pz_tv_cfg_${code}`, JSON.stringify(r.data)); else localStorage.removeItem(`pz_tv_cfg_${code}`);
    if (lastReload.current && r.data.reload_at && r.data.reload_at !== lastReload.current) { bridge()?.clearCache?.(); window.location.reload(); return; }
    lastReload.current = r.data.reload_at; setCfg(r.data);
  }, [code, company]);
  const waiting = !cfg || cfg.status === "unknown";
  useEffect(() => { load(); const t = setInterval(load, waiting ? 8000 : 60000); return () => clearInterval(t); }, [load, waiting]);
  useEffect(() => { const t = setInterval(() => setBi((x) => x + 1), 5000); return () => clearInterval(t); }, []);
  useEffect(() => { window.__pzToast = setMsg; }, []);
  useEffect(() => {
    window.__pzInstallDone = (pkg, ok, why) => {
      setTick((x) => x + 1);
      if (!ok) { queue.current = []; return setMsg(why || "Instalação não concluída"); }
      tried.current[pkg] = 0;
      const next = queue.current.shift();
      if (next) bridge()?.installApk(next.apk || next.link, next.package || "", !!next.uninstall_old); else setMsg("Apps prontos");
    };
    const f = () => setTick((x) => x + 1);
    window.addEventListener("focus", f);
    return () => window.removeEventListener("focus", f);
  }, []);
  useEffect(() => {  // tells the panel which launcher, Android and apps this box has (every 30 min)
    const b = bridge();
    if (!b?.getInfo || !cfg || cfg.status === "unknown" || Date.now() - reported.current < 1800000) return;
    reported.current = Date.now();
    try { axios.post(`${API}/launcher/${company}/device/${cfg.code}/report`, { ...JSON.parse(b.getInfo()), apps: JSON.parse(b.listApps?.() || "[]") }).catch(() => {}); } catch { /* old app version */ }
  }, [cfg, company]);
  useEffect(() => {  // remote buttons remapped in the panel (used by the Android accessibility service)
    if (cfg?.keymap && bridge()?.setKeyMap) bridge().setKeyMap(JSON.stringify(cfg.keymap));
  }, [cfg?.keymap]);
  useEffect(() => {  // required apps: installed/updated without a tap (each app retried at most once an hour)
    const b = bridge();
    if (!b?.installApk || !cfg?.layout || document.hidden || queue.current.length) return;
    try { if (JSON.parse(b.getInfo?.() || "{}").can_install === false) return; } catch { /* old app version */ }
    const top = [...(cfg.layout.main || []), ...(cfg.layout.apps || [])];
    const all = [...top, ...top.flatMap((a) => a.items || [])];
    const now = Date.now();
    const need = all.filter((a, i) => all.findIndex((x) => x.id === a.id) === i && a.required && !a.uninstall_old && appStatus(a) !== "ok" && now - (tried.current[a.package] || 0) > 3600000);
    if (!need.length) return;
    need.forEach((a) => { tried.current[a.package] = now; });
    const [first, ...rest] = need;
    queue.current = rest; setMsg(`Instalando ${need.length} app(s) obrigatório(s)…`);
    b.installApk(first.apk || first.link, first.package || "", false);
  }, [cfg]);
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(""), 4000); return () => clearTimeout(t); } }, [msg]);
  useSpatialNav(useCallback(() => setOverlay(null), []));

  if (!cfg || cfg.status === "unknown") return <BlueScreen code={code} brand={cfg?.brand} trial={cfg?.trial} offline={tried1 && (offline || !cfg)} onRetry={load} company={company} />;
  const L = cfg.layout || {}; const T = L.theme || {}; const sel = T.select || "#10B981";
  const cardBg = (alpha) => `${T.card || "#1F2937"}${Math.round(((alpha ?? T.opacity ?? 80) / 100) * 255).toString(16).padStart(2, "0")}`;
  const guard = async (what, fn) => {
    if (cfg.passwords_off || (what === "wifi" && !cfg.wifi_lock)) return fn();
    const pw = window.prompt("Senha:");
    if (!pw) return;
    const r = await axios.post(`${API}/launcher/${company}/device/${cfg.code}/unlock`, { password: pw }).catch(() => null);
    r?.data.ok ? fn() : setMsg("Senha incorreta");
  };
  // MXQ "APPS"/"SETUP" buttons caught by the Android accessibility service: password first, then the launcher's own screens
  window.__pzGuard = (w) => guard("settings", () => (w === "APPS" ? setOverlay({ all: JSON.parse(bridge()?.listApps?.() || "[]") }) : bridge()?.openSettings?.()));
  const open = (a) => (a.kind === "drawer" ? setOverlay({ drawer: a }) : launch(a, setMsg));
  const allApps = [...(L.main || []), ...(L.apps || []), ...[...(L.main || []), ...(L.apps || [])].flatMap((a) => a.items || [])];
  const pending = bridge() ? allApps.filter((a, i) => allApps.findIndex((x) => x.id === a.id) === i && appStatus(a) !== "ok") : [];
  const hs = (() => { try { return JSON.parse(bridge()?.homeStatus?.() || "null"); } catch { return null; } })();
  const setup = hs ? [
    !hs.default_home && ["tv-setup-home", "Definir como tela inicial", () => bridge().askDefaultHome()],
    !hs.boot && ["tv-setup-boot", "Abrir sozinha ao ligar a TV Box", () => { setMsg('Ative "Sobrepor a outros apps" para a Pulse Zoom Launcher'); bridge().askOverlay(); }],
    !hs.home_button && ["tv-setup-homebtn", "Botão Home volta para a launcher", () => { setMsg('Em Acessibilidade, ligue "Pulse Zoom - botão Home"'); bridge().askAccessibility(); }],
  ].filter(Boolean) : [];
  const canInstall = (() => { try { return JSON.parse(bridge()?.getInfo?.() || "{}").can_install !== false; } catch { return true; } })();
  const installAll = () => {
    if (!canInstall) return bridge()?.openInstallPermission?.();
    const [first, ...rest] = pending.filter((a) => !a.uninstall_old);
    if (!first) return setMsg("Os apps marcados para desinstalar a versão antiga precisam ser abertos um por um.");
    queue.current = rest; bridge().installApk(first.apk || first.link, first.package || "", false);
  };
  const banner = L.banners?.length ? L.banners[bi % L.banners.length] : null;
  const Banner = banner && L.banner_pos !== "hidden" && (
    <Tile testId="tv-banner" sel={sel} onClick={() => banner.link && launch({ ...banner, kind: "link" }, setMsg)} className="w-full h-56 overflow-hidden"><img src={banner.icon} alt={banner.name} className="w-full h-full object-cover rounded-2xl" /></Tile>);
  const icon = (a, big, i) => (
    <Tile key={a.id} testId={`tv-app-${a.name}`} sel={sel} autoFocus={big && i === 0} onClick={() => open(a)}
      className={`relative isolate ${big ? MAIN[L.icon_size || "md"] : SZ[T.card_size || L.icon_size || "md"]} flex flex-col items-center justify-center gap-2 p-3`}>
      <div style={{ background: cardBg() }} className="absolute inset-0 rounded-2xl -z-10" />
      {(() => { const st = appStatus(a); return st !== "ok" && <span data-testid={`tv-app-badge-${a.name}`} className={`absolute top-2 right-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${st === "update" ? "bg-amber-400 text-amber-950" : "bg-sky-400 text-sky-950"}`}>{st === "update" ? "Atualizar" : "Baixar"}</span>; })()}
      {a.icon ? <img src={a.icon} alt="" className={`${big ? "h-20" : "h-14"} object-contain`} /> : a.kind === "drawer" ? <Folder className="h-12 w-12" style={{ color: T.icon }} /> : <div className="h-14 w-14 rounded-xl bg-white/10" />}
      <span className={`${big ? "text-xl" : "text-sm"} font-semibold truncate max-w-full`} style={{ color: T.text }}>{a.name}</span>
    </Tile>);
  const expiredTitle = cfg.status === "expired" ? "Sua ativação expirou" : cfg.status === "blocked" ? "Dispositivo bloqueado" : cfg.status === "inactive" ? "Dispositivo ainda não ativado" : "";
  return (
    <div data-testid="tv-home" className="h-screen overflow-hidden text-white bg-[#05070B] bg-cover bg-center" style={{ backgroundImage: (L.backgrounds?.length ? L.backgrounds[Math.floor(bi / 6) % L.backgrounds.length] : L.background) ? `url(${L.backgrounds?.length ? L.backgrounds[Math.floor(bi / 6) % L.backgrounds.length] : L.background})` : undefined, color: T.text, transition: "background-image 1s" }}>
      <div className="h-full overflow-y-auto bg-black/30 px-12 py-8 space-y-6">
        <header className={`flex items-center gap-6 ${L.logo_pos === "center" ? "justify-center" : ""}`}>
          {L.logo_pos !== "right" && L.logo && <img src={L.logo} alt="logo" className="h-16 object-contain" />}
          <div className="flex-1" />
          {L.logo_pos === "right" && L.logo && <img src={L.logo} alt="logo" className="h-16 object-contain" />}
          <Clock size={L.clock_size || "md"} allow={cfg.allow_datetime} />
          {[["wifi", Wifi, () => guard("wifi", () => bridge()?.openWifi?.() ?? setMsg("Wi-Fi abre no app da TV"))],
            ["settings", Settings, () => guard("settings", () => bridge()?.openSettings?.() ?? setMsg("Configurações abrem no app da TV"))],
            ["bell", Bell, () => setOverlay({ notes: true })]].map(([k, Icon, fn]) => (
            <Tile key={k} testId={`tv-icon-${k}`} sel={sel} onClick={fn} className="relative p-3 bg-white/10"><Icon className="h-7 w-7" style={{ color: T.icon }} />
              {k === "bell" && cfg.notifications?.length > 0 && <span className="absolute -top-1 -right-1 h-5 min-w-5 px-1 rounded-full bg-rose-500 text-xs grid place-items-center">{cfg.notifications.length}</span>}</Tile>))}
        </header>
        {cfg.status === "active" && cfg.days_left !== null && cfg.days_left <= 3 && (
          <button data-tv data-testid="tv-warning" onClick={() => setOverlay({ license: true })}
            className={`w-full rounded-2xl px-6 py-3 text-xl font-semibold outline-none focus:ring-4 ring-white ${cfg.days_left === 0 ? "bg-rose-600 animate-pulse" : "bg-amber-500 text-amber-950"}`}>
            {cfg.trial_until ? `Teste grátis até ${new Date(cfg.trial_until).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}. Fale com o revendedor para ativar.`
              : cfg.days_left === 0 ? "URGENTE: seu plano vence hoje! Toque para pagar." : `Seu plano vence em ${cfg.days_left} dia(s). Toque para renovar.`}</button>)}
        {L.message && <p className="text-lg opacity-90">{L.message}</p>}
        {setup.length > 0 && (
          <div data-testid="tv-setup" className="w-full rounded-2xl bg-black/40 p-3 space-y-2">
            <p className="text-sm opacity-80">Configure a launcher nesta TV Box:</p>
            <div className="flex flex-wrap gap-2">{setup.map(([id, label, fn]) => (
              <button key={id} data-tv data-testid={id} onClick={fn} className="rounded-xl px-4 py-2 text-base font-semibold outline-none focus:ring-4 ring-white bg-amber-400/90 text-amber-950">{label}</button>))}</div>
          </div>)}
        {pending.length > 0 && (
          <button data-tv data-testid="tv-install-all" onClick={installAll} className="w-full rounded-2xl px-6 py-3 text-xl font-semibold outline-none focus:ring-4 ring-white bg-sky-500/90 text-sky-950 inline-flex items-center gap-3">
            {canInstall ? <Download className="h-6 w-6" /> : <ShieldCheck className="h-6 w-6" />}
            {canInstall ? `Instalar/atualizar todos (${pending.length} app${pending.length > 1 ? "s" : ""})` : "Permitir que a launcher instale apps"}</button>)}
        {offline && <p data-testid="tv-offline-badge" className="inline-block rounded-lg bg-amber-400 px-3 py-1 text-sm font-bold text-amber-950">Sem conexão com o painel — usando os dados guardados</p>}
        {L.banner_pos === "top" && Banner}
        {L.banner_pos === "right" && Banner && (L.main || []).length > 0 ? (
          <div data-testid="tv-main-right" className="flex gap-6 items-stretch h-[26rem]">
            <div className="w-[36%] shrink-0 flex flex-col gap-4 [&>*]:!w-full [&>*]:!h-auto [&>*]:flex-1">{(L.main || []).map((a, i) => icon(a, true, i))}</div>
            <div className="flex-1 min-w-0 h-full rounded-2xl bg-white/5 [&_[data-testid=tv-banner]]:!h-full">{Banner}</div>
          </div>
        ) : <div className="flex flex-wrap gap-6">{(L.main || []).map((a, i) => icon(a, true, i))}</div>}
        {L.banner_pos === "middle" && Banner}
        <div className="flex flex-wrap gap-5">{(L.apps || []).map((a) => icon(a, false))}
          {bridge() && <Tile testId="tv-all-apps" sel={sel} onClick={() => setOverlay({ all: JSON.parse(bridge().listApps?.() || "[]") })} className={`${SZ.md} flex flex-col items-center justify-center gap-2 bg-white/10`}><Grid3x3 className="h-12 w-12" /><span>Todos os apps</span></Tile>}
          {bridge() && <Tile testId="tv-clear-memory" sel={sel} onClick={() => { bridge().clearMemory?.(); setMsg("Memória limpa"); }} className={`${SZ.md} flex flex-col items-center justify-center gap-2 bg-white/10`}><Trash2 className="h-12 w-12" /><span>Limpar memória</span></Tile>}
          {cfg.status === "active" && <Tile testId="tv-license" sel={sel} onClick={() => setOverlay({ license: true })} className={`${SZ.md} flex flex-col items-center justify-center gap-2 bg-white/10`}><RefreshCw className="h-12 w-12" /><span>Minha assinatura</span></Tile>}
        </div>
        {L.banner_pos === "bottom" && Banner}
      </div>
      {cfg.status !== "active" && !overlay && <Info cfg={cfg} company={company} title={cfg.message || expiredTitle} onPaid={load} />}
      {overlay?.license && <Info cfg={cfg} company={company} title={`Licença ativa até ${fmt(cfg.expires_at)}`} onPaid={() => { setOverlay(null); load(); }} onClose={() => setOverlay(null)} />}
      {overlay?.drawer && (
        <div data-testid="tv-drawer" className="fixed inset-0 z-30 bg-black/80 p-16"><p className="text-3xl font-bold mb-6">{overlay.drawer.name}</p>
          <div className="flex flex-wrap gap-5">{(overlay.drawer.items || []).map((a, i) => icon(a, false, i))}
            <Tile testId="tv-drawer-close" sel={sel} onClick={() => setOverlay(null)} className={`${SZ.md} grid place-items-center bg-white/10`}><X className="h-10 w-10" /></Tile></div></div>)}
      {overlay?.notes && (
        <div data-testid="tv-notifications" className="fixed inset-0 z-30 bg-black/85 p-16 overflow-y-auto space-y-4"><p className="text-3xl font-bold">Notificações</p>
          {(cfg.notifications || []).length === 0 && <p className="text-xl opacity-70">Nenhuma notificação.</p>}
          {(cfg.notifications || []).map((n) => (
            <div key={n.id} data-tv tabIndex={0} className="rounded-2xl bg-white/10 p-5 outline-none focus:ring-4 ring-white max-w-3xl">
              <p className="text-sm opacity-60">{new Date(n.at).toLocaleString("pt-BR")}</p><p className="text-2xl font-semibold">{n.subject}</p><p className="text-lg opacity-90 whitespace-pre-wrap">{n.text}</p>
              {n.file && n.media === "image" && <img src={n.file} alt="" className="mt-3 max-h-80 rounded-xl" />}
              {n.file && n.media === "video" && <video src={n.file} controls autoPlay muted className="mt-3 max-h-80 rounded-xl" />}
            </div>))}
          <Tile testId="tv-notifications-close" autoFocus sel={sel} onClick={() => setOverlay(null)} className="px-8 py-3 bg-white/10 text-xl">Fechar</Tile></div>)}
      {overlay?.all && (
        <div data-testid="tv-all-apps-list" className="fixed inset-0 z-30 bg-black/90 p-12 overflow-y-auto"><p className="text-3xl font-bold mb-4">Todos os apps</p>
          {overlay.all.map((a) => (
            <div key={a.package} className="flex items-center gap-4 py-2 text-lg"><span className="flex-1">{a.name} <span className="opacity-50 text-sm">v{a.version} · {a.package}</span></span>
              <Tile sel={sel} onClick={() => bridge().openApp(a.package)} className="px-4 py-2 bg-white/10">Abrir</Tile>
              <Tile sel={sel} onClick={() => bridge().forceStop?.(a.package)} className="px-4 py-2 bg-white/10">Forçar parada</Tile>
              <Tile sel={sel} onClick={() => bridge().uninstall?.(a.package)} className="px-4 py-2 bg-rose-500/30">Desinstalar</Tile></div>))}
          <Tile sel={sel} autoFocus onClick={() => setOverlay(null)} className="mt-4 px-8 py-3 bg-white/10 text-xl">Fechar</Tile></div>)}
      {msg && <div data-testid="tv-toast" className="fixed bottom-8 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-black/80 px-6 py-3 text-xl">{msg}</div>}
    </div>
  );
}
