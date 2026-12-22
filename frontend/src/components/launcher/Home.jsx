import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Coins, LayoutGrid, AppWindow, Users, CalendarClock, Wallet, MonitorSmartphone, Download, ListVideo, ChevronRight, Copy, Pencil, Plus } from "lucide-react";
import { useLb, Card, fmtD } from "@/components/launcher/shared";
import { CreateCredits } from "@/components/launcher/Resellers";

const Big = ({ icon: I, label, value, foot, testId, tone = "text-[var(--lb-text)]", onEdit, editIcon: E = Pencil, editLabel }) => (
  <Card className="lb-rise">
    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--lb-muted)]"><I className="h-4 w-4" /><span className="flex-1">{label}</span>
      {onEdit && <button data-testid={`${testId}-edit`} onClick={onEdit} title={editLabel} className="p-1.5 rounded-md bg-[var(--lb-hover)] hover:text-[var(--lb-text)] inline-flex items-center gap-1 text-xs"><E className="h-3.5 w-3.5" />{editLabel}</button>}</div>
    <p data-testid={testId} className={`mt-2 text-4xl font-extrabold tabular-nums ${tone}`}>{value ?? "—"}</p>
    {foot && <p className="text-xs text-[var(--lb-muted)] mt-1">{foot}</p>}
  </Card>
);

export function HomePage({ me, s, setPage, reseller, onChanged }) {
  const { client, company } = useLb();
  const [cc, setCc] = useState(null);
  const admin = me.kind === "root" && me.is_admin;
  const [soon, setSoon] = useState([]);
  useEffect(() => { client.get("/devices", { params: { expiring: true } }).then((r) => setSoon(r.data.items.slice(0, 5))).catch(() => {}); }, [client]);
  const link = `${window.location.origin}/revenda-tv?empresa=${company}`;
  const short = [["launcher", "Gerenciar launcher", LayoutGrid], ["devices", "Clientes / dispositivos", MonitorSmartphone], ["download", "Baixar Launcher", Download], ["videos", "Vídeos tutoriais", ListVideo]];
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Bem-vindo(a), {me.name?.split(" ")[0]}</h1><p className="text-sm text-[var(--lb-muted)] mt-1">Resumo da sua conta</p></div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Big icon={Coins} label="Créditos ANUAL" value={s.balance?.annual} testId="lb-credits-annual" tone="text-[var(--lb-accent)]" onEdit={admin ? () => setCc("annual") : null} editIcon={Plus} editLabel="Criar" foot={`Validade: ${s.balance?.credits_until ? fmtD(s.balance.credits_until) : "sem validade"}`} />
        <Big icon={Coins} label="Créditos 2 ANOS" value={s.balance?.two_years} testId="lb-credits-2y" tone="text-[var(--lb-accent)]" onEdit={admin ? () => setCc("two_years") : null} editIcon={Plus} editLabel="Criar" foot={`Validade branding: ${me.branding_until ? fmtD(me.branding_until) : "sem validade"}`} />
        <Big icon={LayoutGrid} label="Limite de layouts" value={<>{s.layouts}<span className="text-lg text-[var(--lb-muted)]"> / {s.limits?.layouts}</span></>} testId="lb-stat-layouts"
          onEdit={admin ? () => setPage("settings:admin") : null} />
        <Big icon={AppWindow} label="Limite de aplicativos" value={<>{s.apps}<span className="text-lg text-[var(--lb-muted)]"> / {s.limits?.apps}</span></>} testId="lb-stat-apps"
          onEdit={admin ? () => setPage("settings:admin") : null} />
      </div>
      <CreateCredits open={!!cc} plan={cc || "annual"} onClose={() => setCc(null)} onDone={onChanged} />
      <div className="grid sm:grid-cols-3 gap-3">
        <Big icon={Users} label="Clientes" value={s.devices} testId="lb-stat-devices" foot={`${s.active ?? 0} ativos · ${s.expired ?? 0} expirados`} />
        <Big icon={CalendarClock} label="Expirando (5 dias)" value={s.expiring} testId="lb-stat-expiring" tone="text-amber-400" />
        <Big icon={Wallet} label="Revendas" value={s.resellers} testId="lb-stat-resellers" />
      </div>
      <div className="grid lg:grid-cols-2 gap-3">
        <Card>
          <h3 className="font-bold mb-3">Atalhos rápidos</h3>
          <div className="grid sm:grid-cols-2 gap-2">{short.map(([k, l, I]) => (
            <button key={k} data-testid={`lb-short-${k}`} onClick={() => setPage(k)} className="flex items-center gap-2.5 rounded-lg bg-[var(--lb-hover)] px-3 py-3 text-sm text-left hover:ring-1 hover:ring-[var(--lb-accent)] transition-shadow">
              <I className="h-4 w-4 text-[var(--lb-accent)]" />{l}</button>))}</div>
        </Card>
        <Card data-testid="lb-home-expiring">
          <div className="flex items-center justify-between mb-3"><h3 className="font-bold">Dispositivos expirando</h3>
            <button data-testid="lb-home-expiring-all" onClick={() => setPage("devices")} className="text-sm text-[var(--lb-accent)] inline-flex items-center">Ver todos <ChevronRight className="h-4 w-4" /></button></div>
          {soon.length === 0 && <p className="text-sm text-[var(--lb-muted)]">Nenhum cliente vence nos próximos 5 dias.</p>}
          <div className="space-y-2">{soon.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-lg bg-[var(--lb-hover)] px-3 py-2.5">
              <div className="flex-1 min-w-0"><p className="text-sm truncate">{d.name || d.code}</p><p className="text-xs text-[var(--lb-muted)]">{d.code} · vence {fmtD(d.expires_at)}</p></div>
              <span className="text-xs font-semibold text-amber-400 inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" />Expirando</span>
            </div>))}</div>
        </Card>
      </div>
      {!reseller && <Card data-testid="lb-reseller-link" className="text-sm space-y-2">
        <h3 className="font-bold">Painel das revendas</h3>
        <p className="text-xs text-[var(--lb-muted)]">Suas revendas entram neste endereço com o login e a senha que você criar em "Gerenciar revendas".</p>
        <div className="flex gap-2 items-center"><code className="flex-1 truncate rounded-lg bg-[var(--lb-input)] border border-[var(--lb-line)] px-3 py-2 text-xs">{link}</code>
          <button data-testid="lb-reseller-link-copy" onClick={() => { navigator.clipboard.writeText(link); toast.success("Link copiado"); }} className="p-2 text-[var(--lb-muted)] hover:text-[var(--lb-accent)]"><Copy className="h-4 w-4" /></button></div>
      </Card>}
    </div>
  );
}
