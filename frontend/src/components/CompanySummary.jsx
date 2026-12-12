import { useEffect, useState } from "react";
import { MessagesSquare, UserPlus, Users, ShoppingBag, Gift, Copy } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const monthName = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

const ReferralCard = ({ r }) => (
  <div data-testid="referral-card" className="mt-4 rounded-2xl border border-fuchsia-400/20 bg-fuchsia-500/[0.06] p-5 flex flex-wrap items-center gap-4">
    <div className="h-10 w-10 rounded-xl bg-fuchsia-500/15 grid place-items-center"><Gift className="h-5 w-5 text-fuchsia-300" /></div>
    <div className="flex-1 min-w-[220px]">
      <p className="font-semibold">Indique e ganhe um mês grátis</p>
      <p className="text-xs text-slate-400 mt-0.5">Mande seu link para outra empresa. Quando ela assinar e pagar a primeira mensalidade, você ganha 1 mês grátis.</p>
      <p data-testid="referral-stats" className="text-xs text-slate-300 mt-1">
        {r.referrals.length} indicação(ões) que assinaram · {r.credits} mês(es) grátis a receber · {r.given} já recebido(s)
      </p>
    </div>
    <button data-testid="referral-copy-link" onClick={() => { navigator.clipboard.writeText(r.link); toast.success("Link de indicação copiado"); }}
      className="h-9 inline-flex items-center gap-2 rounded-lg bg-fuchsia-400 px-4 text-sm font-semibold text-fuchsia-950 hover:bg-fuchsia-300 transition-colors">
      <Copy className="h-4 w-4" /> Copiar meu link
    </button>
  </div>
);

// Month at a glance for the company's admins (top of Métricas).
export const CompanySummary = () => {
  const { user } = useAuth();
  const [s, setS] = useState(null);
  useEffect(() => { if (user?.role === "admin") api.get("/company/summary").then((r) => setS(r.data)).catch(() => {}); }, [user?.role]);
  if (!s) return null;
  const items = [
    { k: "conversations", label: "Atendimentos no mês", value: s.conversations, icon: MessagesSquare, color: "text-cyan-300" },
    { k: "new-clients", label: "Clientes novos", value: s.new_clients, icon: UserPlus, color: "text-emerald-300" },
    { k: "clients", label: "Clientes ativos", value: s.clients, icon: Users, color: "text-sky-300" },
    { k: "sales", label: `Vendas (${s.sales})`, value: brl(s.sales_cents), icon: ShoppingBag, color: "text-amber-300" },
  ];
  return (
    <section data-testid="company-summary" className="mt-8">
      <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold">Resumo de {monthName(s.month)}</p>
      <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {items.map(({ k, label, value, icon: Icon, color }) => (
          <div key={k} data-testid={`summary-${k}`} className="rounded-2xl border border-white/[0.08] bg-[#111622]/90 p-5">
            <Icon className={`h-5 w-5 ${color}`} />
            <p className="mt-3 text-2xl font-extrabold tracking-tight">{value}</p>
            <p className="text-xs text-slate-400 mt-1">{label}</p>
          </div>
        ))}
      </div>
      {s.referral && <ReferralCard r={s.referral} />}
    </section>
  );
};
