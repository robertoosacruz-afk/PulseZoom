import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import { api } from "@/lib/api";

const TEXT = {
  trial: [CheckCircle2, "text-emerald-400", "Assinatura confirmada!", "Seu teste grátis de 15 dias começou. Vamos entrar em contato pelo WhatsApp com o acesso ao seu espaço."],
  active: [CheckCircle2, "text-emerald-400", "Assinatura ativa!", "Pagamento confirmado. Vamos entrar em contato pelo WhatsApp com o acesso ao seu espaço."],
  pending_payment: [Clock, "text-amber-300", "Aguardando confirmação do Mercado Pago", "Assim que o Mercado Pago confirmar o cadastro do pagamento, esta tela atualiza sozinha."],
};

export default function SignupThanks() {
  const [params] = useSearchParams();
  const id = params.get("empresa");
  const [c, setC] = useState(null);
  useEffect(() => {
    if (!id) return;
    const load = () => api.get(`/signup/company/${id}`).then((r) => setC(r.data)).catch(() => setC({ status: "missing" }));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [id]);
  const [Icon, color, title, desc] = TEXT[c?.status] || [AlertTriangle, "text-rose-300", c ? "Não encontramos o cadastro ativo" : "Carregando…", c ? "Se você já cadastrou o pagamento, aguarde alguns minutos ou fale com o suporte." : ""];
  return (
    <div data-testid="signup-thanks" className="min-h-screen bg-[#07090D] text-slate-100 grid place-items-center p-6">
      <div className="max-w-md text-center">
        <Icon className={`h-14 w-14 mx-auto ${color}`} />
        <h1 data-testid="signup-thanks-title" className="mt-5 text-3xl font-extrabold">{title}</h1>
        {c?.company && <p className="mt-2 text-sm text-slate-400">{c.company}</p>}
        <p className="mt-4 text-sm text-slate-300">{desc}</p>
      </div>
    </div>
  );
}
