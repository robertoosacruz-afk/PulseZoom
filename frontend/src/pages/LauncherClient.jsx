import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Tv, LogOut, Loader2 } from "lucide-react";
import { PayBox } from "@/pages/TvScreen";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (d) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR") : "—");
const STATE = { active: ["Ativo", "bg-emerald-500"], expired: ["Vencido", "bg-rose-500"], blocked: ["Bloqueado", "bg-rose-500"], inactive: ["Inativo", "bg-slate-500"] };

// Client portal: device code + password set by the reseller; shows plan, due date, payments and lets the client pay.
export default function LauncherClient() {
  const company = new URLSearchParams(window.location.search).get("empresa") || "company_1";
  const [tok, setTok] = useState(() => sessionStorage.getItem(`pz_cli_${company}`) || "");
  const [f, setF] = useState({ code: "", password: "" });
  const [me, setMe] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const out = () => { sessionStorage.removeItem(`pz_cli_${company}`); setTok(""); setMe(null); };
  const load = useCallback(async () => {
    if (!tok) return;
    try {
      const m = (await axios.get(`${API}/launcher/${company}/client/me`, { headers: { "X-LB-Client": tok } })).data;
      setMe(m); setCfg((await axios.get(`${API}/launcher/${company}/device/${m.code}`, { params: { portal: true } })).data);
    } catch { out(); }
  }, [tok, company]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const login = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { const r = await axios.post(`${API}/launcher/${company}/client/login`, f); sessionStorage.setItem(`pz_cli_${company}`, r.data.token); setTok(r.data.token); }
    catch (x) { setErr(x.response?.data?.detail || "Não foi possível entrar"); } finally { setBusy(false); }
  };
  if (!me) return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 grid place-items-center p-6">
      <form onSubmit={login} data-testid="cli-login" className="w-full max-w-sm space-y-3 rounded-2xl border border-[#1E2A44] bg-[#111A2E] p-6">
        <div className="flex items-center gap-2"><span className="h-9 w-9 rounded-xl bg-cyan-400 text-[#05202a] grid place-items-center"><Tv className="h-5 w-5" /></span><h1 className="text-xl font-extrabold">Área do cliente</h1></div>
        <p className="text-xs text-slate-400">Entre com o código que aparece na sua TV Box e a senha que o seu revendedor passou.</p>
        <input data-testid="cli-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="Código do dispositivo" className="w-full h-10 rounded-md bg-[#0D1526] border border-[#1E2A44] px-3 font-mono outline-none focus:border-cyan-400" />
        <input data-testid="cli-password" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Senha" className="w-full h-10 rounded-md bg-[#0D1526] border border-[#1E2A44] px-3 outline-none focus:border-cyan-400" />
        {err && <p data-testid="cli-error" className="text-sm text-rose-400">{err}</p>}
        <button data-testid="cli-submit" disabled={busy} className="w-full h-10 rounded-md bg-cyan-400 text-[#05202a] font-bold inline-flex items-center justify-center gap-2">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Entrar</button>
      </form>
    </div>
  );
  const [label, dot] = STATE[me.status] || STATE.inactive;
  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 p-6">
      <div className="max-w-xl mx-auto space-y-4">
        <div className="flex items-center justify-between"><h1 className="text-2xl font-extrabold">Olá, {me.name || me.code}</h1>
          <button data-testid="cli-logout" onClick={out} className="text-slate-400 hover:text-rose-400"><LogOut className="h-5 w-5" /></button></div>
        <div data-testid="cli-plan" className="rounded-2xl border border-[#1E2A44] bg-[#111A2E] p-5 space-y-1 text-sm">
          <p className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${dot}`} /><b data-testid="cli-status">{label}</b></p>
          <p>Aparelho: <b className="font-mono">{me.code}</b></p>
          <p>Plano: <b>{me.plan ? `${me.plan.name} · ${brl(me.plan.price_cents)} / ${me.plan.days} dias` : "—"}</b></p>
          <p>Vencimento: <b data-testid="cli-expires">{fmt(me.expires_at)}</b></p>
        </div>
        {cfg && (cfg.can_pay || cfg.pix_static) && <div className="rounded-2xl border border-[#1E2A44] bg-[#111A2E] p-5 text-center"><h2 className="font-bold mb-3">Renovar agora</h2><PayBox cfg={cfg} company={company} onPaid={load} /></div>}
        <div data-testid="cli-payments" className="rounded-2xl border border-[#1E2A44] bg-[#111A2E] p-5 text-sm">
          <h2 className="font-bold mb-2">Pagamentos</h2>
          {!me.payments.length && <p className="text-slate-400">Nenhum pagamento registrado.</p>}
          {me.payments.map((p, i) => <p key={i} className="flex justify-between border-b border-[#1E2A44] py-1"><span>{fmt(p.paid_at)}</span><span>{brl(p.amount)}</span></p>)}
        </div>
      </div>
    </div>
  );
}
