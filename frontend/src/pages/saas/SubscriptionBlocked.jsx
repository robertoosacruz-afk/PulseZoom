import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { DebtBlocked } from "@/components/DebtBlocked";
import { CreditCard, LogOut, RefreshCw, Loader2 } from "lucide-react";
import { SubscribeDialog } from "@/components/SubscribeDialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";

export default function SubscriptionBlocked() {
  const { user, logout, refresh } = useAuth();
  const pending = user?.company_status === "pending_payment";
  const expired = user?.company_status === "expired";
  const [busy, setBusy] = useState(false);
  const [debt, setDebt] = useState(null);
  useEffect(() => { if (user?.company_status === "suspended") api.get("/company/debt").then((r) => r.data.debt && setDebt(r.data)).catch(() => {}); }, [user?.company_status]);
  const [choose, setChoose] = useState(false);
  const subscribe = () => setChoose(true);
  if (debt) return <DebtBlocked debt={debt} user={user} refresh={refresh} logout={logout} />;
  return (
    <div data-testid="subscription-blocked-screen" className="min-h-screen bg-[#0A0D14] bg-grid text-slate-100 grid place-items-center p-6">
      <div className="w-full max-w-md bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-8 text-center shadow-2xl">
        <div className="mx-auto h-16 w-16 rounded-full grid place-items-center bg-amber-500/10">
          <CreditCard className="h-8 w-8 text-amber-400" />
        </div>
        <h1 data-testid="subscription-blocked-title" className="mt-5 text-2xl font-bold tracking-tight">
          {expired ? "Seu teste grátis terminou" : pending ? "Falta concluir a assinatura" : "Assinatura suspensa"}
        </h1>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          {expired
            ? `Assine para continuar usando o Pulse Zoom da ${user?.company_name || "sua empresa"}. Seus dados, clientes e conversas continuam guardados.`
            : pending
            ? `Cadastre o cartão no Mercado Pago para liberar o Pulse Zoom da ${user?.company_name || "sua empresa"}.`
            : `O acesso da ${user?.company_name || "sua empresa"} está pausado. Atualize o cartão ou regularize o pagamento para voltar a usar.`}
        </p>
        <p className="mt-4 text-xs text-slate-500">Conectado como <span className="text-slate-300">{user?.email}</span></p>
        <div className="mt-6 flex flex-wrap gap-2 justify-center">
          {(expired || pending) && (
            <Button data-testid="subscription-blocked-subscribe-btn" onClick={subscribe} disabled={busy} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CreditCard className="h-4 w-4 mr-2" />} Assinar agora
            </Button>
          )}
          <SubscribeDialog open={choose} onOpenChange={setChoose} companyId={user?.company_id} />
          <Button asChild variant={expired || pending ? "outline" : "default"} data-testid="subscription-blocked-manage-btn"
            className={expired || pending ? "bg-transparent border-white/[0.12]" : "bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"}>
            <a href={`/assinatura?empresa=${user?.company_id}`}>Ver minha assinatura</a>
          </Button>
          <Button data-testid="subscription-blocked-refresh-btn" variant="outline" onClick={refresh} className="bg-transparent border-white/[0.12]">
            <RefreshCw className="h-4 w-4 mr-2" /> Já paguei
          </Button>
          <Button data-testid="subscription-blocked-logout-btn" variant="ghost" onClick={logout} className="text-slate-400">
            <LogOut className="h-4 w-4 mr-2" /> Sair
          </Button>
        </div>
      </div>
    </div>
  );
}
