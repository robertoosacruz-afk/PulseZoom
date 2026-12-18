import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, AlertTriangle, CreditCard, XCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { SubscribeDialog } from "@/components/SubscribeDialog";

const MP_SUBSCRIPTIONS = "https://www.mercadopago.com.br/subscriptions";
const TEXT = {
  trial: [CheckCircle2, "text-emerald-400", "Teste grátis liberado", "Use o sistema à vontade durante o teste, sem cartão. Antes do fim do teste, cadastre o cartão para continuar."],
  trial_card: [CheckCircle2, "text-emerald-400", "Teste grátis ativo", "Cartão cadastrado. A primeira mensalidade de R$ 50 é cobrada só no fim do teste."],
  active: [CheckCircle2, "text-emerald-400", "Assinatura ativa", "Tudo certo com o seu pagamento."],
  expired: [Clock, "text-amber-300", "Seu teste grátis terminou", "Assine para voltar a usar. Seus dados, clientes e conversas continuam guardados."],
  pending_payment: [Clock, "text-amber-300", "Falta cadastrar o pagamento", "Conclua o cadastro do cartão no Mercado Pago."],
  suspended: [AlertTriangle, "text-rose-300", "Assinatura suspensa", "O último pagamento não foi aprovado. Atualize o cartão no Mercado Pago para voltar a usar."],
  cancelled: [XCircle, "text-slate-400", "Assinatura cancelada", "Fale com o suporte para voltar."],
};
const d = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");
const btn = "mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg font-bold transition-colors";

// Opens Mercado Pago to register the card (the remaining trial days stay free).
export async function startCheckout(id) {
  try {
    const r = await api.post(`/signup/company/${id}/checkout`);
    window.location.assign(r.data.init_point);
  } catch (err) {
    toast.error(err.response?.data?.detail || "Não foi possível abrir o Mercado Pago. Tente de novo.");
    throw err;
  }
}

// Public subscription page (link with the company id): status, start the subscription, manage the card.
export default function SignupThanks() {
  const [params] = useSearchParams();
  const id = params.get("empresa");
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) { setC({ status: "missing" }); return; }
    const load = () => api.get(`/signup/company/${id}`).then((r) => setC(r.data)).catch(() => setC({ status: "missing" }));
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [id]);
  const key = c?.status === "trial" && c?.has_card ? "trial_card" : c?.status;
  const [Icon, color, title, desc] = TEXT[key] || [AlertTriangle, "text-rose-300", c ? "Assinatura não encontrada" : "Carregando…", c ? "Confira o link ou fale com o suporte." : ""];
  const canEnter = ["trial", "active"].includes(c?.status);
  const needsCard = ["trial", "expired", "pending_payment"].includes(c?.status) && !c?.has_card;
  const [choose, setChoose] = useState(false);
  const subscribe = () => setChoose(true);
  return (
    <div data-testid="subscription-page" className="min-h-screen bg-[#07090D] text-slate-100 grid place-items-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#111622]/90 p-8 text-center">
        <Icon className={`h-14 w-14 mx-auto ${color}`} />
        <h1 data-testid="subscription-title" className="mt-5 text-2xl font-extrabold">{title}</h1>
        {c?.company && <p className="mt-1 text-sm text-slate-400">{c.company}</p>}
        <p className="mt-4 text-sm text-slate-300">{desc}</p>
        {c?.company && (
          <div data-testid="subscription-details" className="mt-6 grid grid-cols-2 gap-3 text-left text-xs">
            <div className="rounded-lg border border-white/[0.07] p-3"><p className="text-slate-500">Plano</p><p className="font-semibold mt-0.5">R$ 50/mês</p></div>
            <div className="rounded-lg border border-white/[0.07] p-3"><p className="text-slate-500">Teste até</p><p data-testid="subscription-trial-end" className="font-semibold mt-0.5">{d(c.trial_ends_at)}</p></div>
            <div className="rounded-lg border border-white/[0.07] p-3 col-span-2"><p className="text-slate-500">Último pagamento</p><p className="font-semibold mt-0.5">{d(c.last_payment_at)}{c.last_payment_status ? ` · ${c.last_payment_status === "approved" ? "aprovado" : c.last_payment_status}` : ""}</p></div>
          </div>
        )}
        <div className="mt-3">
          {canEnter && (
            <a data-testid="subscription-enter-app" href="/sign-up" className={`${btn} bg-emerald-500 text-emerald-950 hover:bg-emerald-400`}>
              Entrar no meu Pulse Zoom
            </a>
          )}
          {canEnter && <p className="mt-2 text-[11px] text-slate-500">Crie seu acesso com o mesmo e-mail do cadastro{c.email_hint ? ` (${c.email_hint})` : ""}: você entra como administrador da sua empresa.</p>}
          {needsCard && (
            <button data-testid="subscription-subscribe" onClick={subscribe} disabled={busy}
              className={`${btn} ${c.status === "trial" ? "border border-white/[0.12] text-slate-200 hover:bg-white/[0.04]" : "bg-emerald-500 text-emerald-950 hover:bg-emerald-400"}`}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
              {c.status === "trial" ? "Pagar agora (cartão ou PIX)" : "Assinar agora (cartão ou PIX)"}
            </button>
          )}
          <SubscribeDialog open={choose} onOpenChange={setChoose} companyId={id} />
          {c?.has_card && ["trial", "active", "suspended"].includes(c?.status) && (
            <>
              <a data-testid="subscription-update-card" href={MP_SUBSCRIPTIONS} target="_blank" rel="noreferrer"
                className={`${btn} ${c.status === "suspended" ? "bg-emerald-500 text-emerald-950 hover:bg-emerald-400" : "border border-white/[0.12] text-slate-200 hover:bg-white/[0.04]"}`}>
                <CreditCard className="h-4 w-4" /> Atualizar cartão no Mercado Pago
              </a>
              <p className="mt-2 text-[11px] text-slate-500">Abre "Assinaturas" na sua conta do Mercado Pago, onde você troca o cartão ou cancela.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
