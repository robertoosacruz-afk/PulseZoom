import { useMemo, useState } from "react";
import axios from "axios";
import { Tv, Loader2 } from "lucide-react";
import { API } from "@/lib/api";
import { LauncherPanel } from "@/pages/LauncherBox";
import { resellerClient, errMsg, inputCls, btnMain } from "@/components/launcher/shared";

const KEY = "pz_lb_reseller";

// Resellers and sub-resellers sign in with the login and password created in the owner's panel.
export default function LauncherReseller() {
  const params = new URLSearchParams(window.location.search);
  const [sess, setSess] = useState(() => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } });
  const [f, setF] = useState({ company: params.get("empresa") || sess?.company || "", username: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const client = useMemo(() => sess && resellerClient(sess.token), [sess]);
  const logout = () => { localStorage.removeItem(KEY); setSess(null); };
  if (client) return <div className="h-screen bg-[#07090D] text-slate-100"><LauncherPanel client={client} reseller onLogout={logout} /></div>;
  const login = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const r = await axios.post(`${API}/launcher-r/login`, f);
      const s = { token: r.data.token, company: f.company };
      localStorage.setItem(KEY, JSON.stringify(s)); setSess(s);
    } catch (e2) { setErr(errMsg(e2, "Não foi possível entrar")); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-screen bg-[#07090D] text-slate-100 grid place-items-center p-4">
      <form onSubmit={login} data-testid="lb-reseller-login" className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#0E121B] p-6 space-y-3">
        <h1 className="text-2xl font-extrabold flex items-center gap-2"><Tv className="h-6 w-6 text-emerald-400" /> Painel da revenda</h1>
        <p className="text-xs text-slate-400">Launcher Box · entre com o login criado pelo seu fornecedor.</p>
        {!params.get("empresa") && <input data-testid="lb-login-company" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} placeholder="Código do painel (está no link que você recebeu)" className={inputCls} />}
        <input data-testid="lb-login-username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} placeholder="Login" className={inputCls} autoComplete="username" />
        <input data-testid="lb-login-password" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Senha" className={inputCls} autoComplete="current-password" />
        {err && <p data-testid="lb-login-error" className="text-xs text-rose-300">{err}</p>}
        <button data-testid="lb-login-submit" disabled={busy || !f.company || !f.username || !f.password} className={`${btnMain} w-full justify-center`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Entrar</button>
      </form>
    </div>
  );
}
