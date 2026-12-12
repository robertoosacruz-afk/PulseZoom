import { CreditCard, LogOut, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";

export default function SubscriptionBlocked() {
  const { user, logout, refresh } = useAuth();
  const pending = user?.company_status === "pending_payment";
  return (
    <div data-testid="subscription-blocked-screen" className="min-h-screen bg-[#0A0D14] bg-grid text-slate-100 grid place-items-center p-6">
      <div className="w-full max-w-md bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-8 text-center shadow-2xl">
        <div className="mx-auto h-16 w-16 rounded-full grid place-items-center bg-amber-500/10">
          <CreditCard className="h-8 w-8 text-amber-400" />
        </div>
        <h1 data-testid="subscription-blocked-title" className="mt-5 text-2xl font-bold tracking-tight">
          {pending ? "Falta concluir a assinatura" : "Assinatura suspensa"}
        </h1>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          {pending
            ? `Cadastre o cartão no Mercado Pago para liberar o Pulse Zoom da ${user?.company_name || "sua empresa"}.`
            : `O acesso da ${user?.company_name || "sua empresa"} está pausado. Atualize o cartão ou regularize o pagamento para voltar a usar.`}
        </p>
        <p className="mt-4 text-xs text-slate-500">Conectado como <span className="text-slate-300">{user?.email}</span></p>
        <div className="mt-6 flex flex-wrap gap-2 justify-center">
          <Button asChild data-testid="subscription-blocked-manage-btn" className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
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
