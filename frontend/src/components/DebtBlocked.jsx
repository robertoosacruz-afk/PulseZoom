import { CreditCard, LogOut, RefreshCw, MessageCircle, Store } from "lucide-react";
import { Button } from "@/components/ui/button";

const brl = (c) => ((c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const wa = (p) => `https://wa.me/${p.length <= 11 ? "55" : ""}${p}`;

// Reseller suspended for a late monthly invoice: amount + pay button; its clients see who to talk to.
export function DebtBlocked({ debt, user, refresh, logout }) {
  const reseller = debt.role === "reseller";
  return (
    <div data-testid="debt-blocked-screen" className="min-h-screen bg-[#0A0D14] bg-grid text-slate-100 grid place-items-center p-6">
      <div className="w-full max-w-md bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-8 text-center shadow-2xl">
        <div className="mx-auto h-16 w-16 rounded-full grid place-items-center bg-rose-500/10">
          {reseller ? <CreditCard className="h-8 w-8 text-rose-400" /> : <Store className="h-8 w-8 text-rose-400" />}
        </div>
        <h1 data-testid="debt-blocked-title" className="mt-5 text-2xl font-bold tracking-tight">{reseller ? "Revenda suspensa por atraso" : "Acesso pausado pela revenda"}</h1>
        {reseller ? (
          <>
            <p className="mt-2 text-sm text-slate-400">A mensalidade da revenda de <b className="text-slate-200">{debt.month}</b> não foi paga. Sua conta e as empresas dos seus clientes estão suspensas.</p>
            <div className="mt-5 rounded-xl border border-white/[0.08] bg-[#0B0E14] p-4">
              <p className="text-xs text-slate-400">{debt.active} empresa(s) ativa(s) × {brl(debt.fee_cents)}</p>
              <p data-testid="debt-amount" className="mt-1 text-3xl font-extrabold text-amber-300">{brl(debt.amount_cents)}</p>
            </div>
            <p className="mt-3 text-xs text-slate-500">Assim que o pagamento for aprovado, tudo volta a funcionar sozinho. Pix costuma liberar em poucos minutos.</p>
          </>
        ) : (
          <p className="mt-2 text-sm text-slate-400">O sistema da {user?.company_name || "sua empresa"} está pausado por uma pendência da revenda <b className="text-slate-200">{debt.reseller}</b>. Seus dados, clientes e conversas continuam guardados. Fale com ela para liberar.</p>
        )}
        <div className="mt-6 flex flex-wrap gap-2 justify-center">
          {reseller && debt.init_point && (
            <Button asChild data-testid="debt-pay-btn" className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              <a href={debt.init_point} target="_blank" rel="noreferrer"><CreditCard className="h-4 w-4 mr-2" /> Pagar {brl(debt.amount_cents)}</a>
            </Button>
          )}
          {!reseller && debt.support_phone && (
            <Button asChild data-testid="debt-support-btn" className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              <a href={wa(debt.support_phone)} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4 mr-2" /> Falar com a revenda</a>
            </Button>
          )}
          <Button data-testid="debt-refresh-btn" variant="outline" onClick={refresh} className="bg-transparent border-white/[0.12]"><RefreshCw className="h-4 w-4 mr-2" /> {reseller ? "Já paguei" : "Atualizar"}</Button>
          <Button data-testid="debt-logout-btn" variant="ghost" onClick={logout} className="text-slate-400"><LogOut className="h-4 w-4 mr-2" /> Sair</Button>
        </div>
        <p className="mt-4 text-xs text-slate-500">Conectado como <span className="text-slate-300">{user?.email}</span></p>
      </div>
    </div>
  );
}
