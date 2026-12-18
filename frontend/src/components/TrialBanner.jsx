import { useState } from "react";
import { Hourglass, CreditCard, Loader2, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SubscribeDialog } from "@/components/SubscribeDialog";

// Subscriber in free trial: days left and a button to subscribe (registering the card keeps the remaining days free).
export const TrialBanner = () => {
  const { user } = useAuth();
  const [busy] = useState(false);
  const [choose, setChoose] = useState(false);
  if (user?.platform_owner || user?.company_status !== "trial" || !user?.trial_ends_at) return null;
  const left = Math.max(0, Math.ceil((new Date(user.trial_ends_at) - Date.now()) / 86400000));
  const end = new Date(user.trial_ends_at).toLocaleDateString("pt-BR");
  const urgent = left <= 3 && !user.has_card;
  const subscribe = () => setChoose(true);
  return (
    <div data-testid="trial-banner"
      className={`shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-6 py-2.5 border-b text-sm ${urgent ? "bg-amber-500/10 border-amber-500/30 text-amber-100" : "bg-sky-500/[0.07] border-sky-400/20 text-slate-200"}`}>
      {user.has_card ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <Hourglass className={`h-4 w-4 ${urgent ? "text-amber-300" : "text-sky-300"}`} />}
      <p data-testid="trial-days-left" className="flex-1 min-w-[200px]">
        {left === 0 ? "Último dia do teste grátis" : <>Faltam <strong>{left} {left === 1 ? "dia" : "dias"}</strong> do teste grátis</>}
        <span className="text-slate-400"> · até {end}</span>
        {user.has_card && <span className="text-slate-400"> · cartão cadastrado, a cobrança começa depois do teste</span>}
      </p>
      {!user.has_card && user.role === "admin" && (
        <button data-testid="trial-subscribe-btn" onClick={subscribe} disabled={busy}
          className="h-8 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3.5 text-xs font-bold text-emerald-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />} Assinar agora
        </button>
      )}
      <SubscribeDialog open={choose} onOpenChange={setChoose} companyId={user.company_id} />
    </div>
  );
};
