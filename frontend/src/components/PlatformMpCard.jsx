import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CreditCard, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

// Full-edition servers: the Mercado Pago account that charges this server's own subscribers.
export function PlatformMpCard() {
  const [info, setInfo] = useState(null);
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api.get("/admin/companies/platform-mp").then((r) => setInfo(r.data)).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!info || info.from_env) return null;
  const save = async () => {
    setBusy(true);
    try { const r = await api.put("/admin/companies/platform-mp", { token, webhook_secret: secret }); toast.success(`Mercado Pago conectado: ${r.data.account}`); setToken(""); setSecret(""); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); } finally { setBusy(false); }
  };
  return (
    <section data-testid="platform-mp-card" className="mt-4 rounded-2xl border border-white/[0.08] bg-[#111622]/90 p-4 space-y-2">
      <h2 className="text-sm font-semibold flex items-center gap-2"><CreditCard className="h-4 w-4 text-sky-400" /> Mercado Pago dos seus assinantes</h2>
      <p data-testid="platform-mp-status" className="text-xs text-slate-400">{info.account ? `Conectado: ${info.account}` : "Ainda não conectado: os assinantes não conseguem pagar."} Cole o Access Token de Produção (Suas integrações → Credenciais).</p>
      <div className="flex flex-wrap gap-2">
        <Input data-testid="platform-mp-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Access Token (APP_USR-...)" className="h-9 flex-1 min-w-[220px] bg-[#1A2130] border-white/[0.08] text-xs" />
        <Input data-testid="platform-mp-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Assinatura secreta do webhook (opcional)" className="h-9 flex-1 min-w-[200px] bg-[#1A2130] border-white/[0.08] text-xs" />
        <Button data-testid="platform-mp-save" size="sm" disabled={busy || token.trim().length < 20} onClick={save} className="h-9 bg-sky-500 hover:bg-sky-400 text-sky-950 font-semibold">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Salvar"}
        </Button>
      </div>
    </section>
  );
}
