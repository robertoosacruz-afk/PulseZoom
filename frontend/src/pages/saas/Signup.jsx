import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, MessageSquare, Users, Store, Timer, ShieldCheck, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

const PERKS = [
  [MessageSquare, "Um número de WhatsApp para toda a equipe atender junto"],
  [Users, "Distribuição automática, etiquetas, notas e respostas rápidas"],
  [Store, "Gestão de clientes, vendas, cobranças e recibos pelo WhatsApp"],
  [Timer, "Alerta de espera, saudação automática e metas da equipe"],
];
const EMPTY = { company: "", document: "", owner_name: "", email: "", phone: "", city: "" };

export default function Signup() {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const rev = new URLSearchParams(window.location.search).get("rev") || "";
  const [rv, setRv] = useState(null);  // reseller's own price, trial and brand
  useEffect(() => { if (rev) api.get(`/signup/reseller/${rev}`).then((r) => setRv(r.data)).catch(() => toast.error("Link de revenda inválido ou ainda não ativado")); }, [rev]);
  const price = `R$ ${((rv?.price_cents ?? 5000) / 100).toLocaleString("pt-BR", { minimumFractionDigits: rv && rv.price_cents % 100 ? 2 : 0 })}`;
  const days = rv?.trial_days ?? 15;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const ref = new URLSearchParams(window.location.search).get("ref") || "";
      const r = await api.post("/signup/company", { ...f, ref, rev });
      window.location.assign(`/assinatura?empresa=${r.data.id}`);  // free trial starts now; card comes later
    } catch (err) {
      const d = err.response?.data?.detail;
      toast.error(Array.isArray(d) ? "Confira os dados: e-mail e telefone precisam ser válidos." : d || "Não foi possível concluir o cadastro");
      setBusy(false);
    }
  };
  const field = (k, label, props = {}) => (
    <div><Label className="text-xs text-slate-400">{label}</Label>
      <Input data-testid={`signup-${k}`} value={f[k]} onChange={set(k)} className="mt-1 bg-[#0B0E14] border-white/[0.1] h-11" {...props} /></div>
  );
  return (
    <div data-testid="signup-page" className="min-h-screen bg-[#07090D] text-slate-100">
      <div className="max-w-6xl mx-auto px-5 py-10 lg:py-16 grid lg:grid-cols-[1.1fr_1fr] gap-12 items-start">
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
          <img src="/pulse-zoom-logo.jpg" alt="Pulse Zoom" className="h-16 rounded-lg border border-white/10" />
          <h1 className="mt-8 text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.05]">Seu atendimento no WhatsApp <span className="text-emerald-400">organizado</span> em um só lugar.</h1>
          {rv && <p data-testid="signup-reseller" className="mt-4 text-sm text-sky-300">Revenda autorizada: <b>{rv.brand}</b>{rv.support_phone ? <> · suporte <a className="underline" href={`https://wa.me/${rv.support_phone.length <= 11 ? "55" : ""}${rv.support_phone}`} target="_blank" rel="noreferrer">WhatsApp</a></> : null}</p>}
          <p className="mt-5 text-base text-slate-400 max-w-xl">Pulse Zoom online: sem instalar nada, sem servidor. Cadastre sua empresa, conecte seu número e coloque a equipe para trabalhar hoje.</p>
          <ul className="mt-8 space-y-4">
            {PERKS.map(([Icon, t]) => <li key={t} className="flex items-start gap-3 text-sm text-slate-300"><span className="h-8 w-8 shrink-0 rounded-lg bg-emerald-500/10 grid place-items-center"><Icon className="h-4 w-4 text-emerald-400" /></span><span className="pt-1.5">{t}</span></li>)}
          </ul>
          <div className="mt-10 inline-flex items-end gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] px-6 py-4">
            <div><p className="text-xs uppercase tracking-widest text-emerald-300 font-bold">Plano único</p><p className="text-4xl font-extrabold">{price}<span className="text-base font-medium text-slate-400">/mês</span></p></div>
            <p data-testid="signup-trial" className="pb-1.5 text-sm text-emerald-200">{days ? `${days} dias grátis para testar` : "Comece hoje"}</p>
          </div>
        </div>
        <form onSubmit={submit} data-testid="signup-form" className="rounded-2xl border border-white/[0.08] bg-[#111622]/90 p-6 sm:p-8 shadow-2xl animate-in fade-in slide-in-from-bottom-6 duration-700">
          <h2 className="text-lg font-bold">Cadastre sua empresa</h2>
          <p className="text-xs text-slate-400 mt-1">Sem cartão: o teste começa na hora. Só no fim dos {days} dias você cadastra o pagamento no Mercado Pago, se quiser continuar.</p>
          <div className="mt-6 grid gap-4">
            {field("company", "Nome da empresa *", { required: true, minLength: 2 })}
            {field("document", "CNPJ ou CPF")}
            {field("owner_name", "Seu nome *", { required: true, minLength: 2 })}
            {field("email", "E-mail *", { type: "email", required: true })}
            {field("phone", "WhatsApp *", { required: true, inputMode: "tel", placeholder: "(11) 99999-9999" })}
            {field("city", "Cidade")}
          </div>
          <Button data-testid="signup-submit" type="submit" disabled={busy} className="mt-6 w-full h-12 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold text-base">
            {busy ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Liberando seu teste…</> : (days ? `Começar ${days} dias grátis` : "Cadastrar minha empresa")}
          </Button>
          <p className="mt-4 flex items-center justify-center gap-2 text-[11px] text-slate-500"><ShieldCheck className="h-3.5 w-3.5" /> Sem cartão no teste · depois {price}/mês pelo Mercado Pago</p>
          <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-slate-500"><Check className="h-3 w-3" /> Já tem conta? <a href="/sign-in" className="underline hover:text-slate-300">Entrar</a></p>
        </form>
      </div>
    </div>
  );
}
