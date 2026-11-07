import { SignIn, SignUp } from "@clerk/react";
import { MessageSquare, Shield, Sparkles, Users } from "lucide-react";
import { motion } from "framer-motion";

export default function Login({ mode = "sign-in" }) {
  return (
    <div className="min-h-screen w-full flex bg-[#0A0D14] text-slate-100">
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden bg-grid flex-col justify-between p-12 border-r border-white/[0.06]">
        <Brand />
        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="max-w-md">
          <h1 className="text-4xl lg:text-5xl font-extrabold tracking-tight">
            Um número, <span className="text-emerald-400">toda a equipe</span> no mesmo lugar.
          </h1>
          <p className="mt-4 text-slate-400 leading-relaxed">
            Conecte seu WhatsApp via QR Code e atenda em time: atribua conversas, deixe notas internas, use respostas rápidas e receba sugestões de IA em português.
          </p>
          <div className="mt-8 grid gap-3">
            <Feature icon={<Users className="h-4 w-4 text-emerald-400" />} title="Caixa compartilhada" desc="Todo o time no mesmo inbox com atribuição." />
            <Feature icon={<Sparkles className="h-4 w-4 text-emerald-400" />} title="IA de respostas" desc="Sugestões contextuais com ajuste de tom." />
            <Feature icon={<Shield className="h-4 w-4 text-emerald-400" />} title="Acesso exclusivo" desc="Login com e-mail e senha, liberado pelo administrador." />
          </div>
        </motion.div>
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} ZapFlow</p>
      </div>

      <div data-testid="auth-panel" className="flex-1 flex flex-col items-center justify-center gap-6 p-4 sm:p-12">
        <div className="lg:hidden"><Brand /></div>
        {mode === "sign-up"
          ? <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
          : <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp />}
      </div>
    </div>
  );
}

const Brand = () => (
  <div className="flex items-center gap-3">
    <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 grid place-items-center">
      <MessageSquare className="h-5 w-5 text-emerald-400" />
    </div>
    <div>
      <p className="font-extrabold tracking-tight text-lg">ZapFlow</p>
      <p className="text-xs text-slate-400 -mt-0.5">Multi-Atendimento WhatsApp</p>
    </div>
  </div>
);

const Feature = ({ icon, title, desc }) => (
  <div className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-[#111622]/60 p-3">
    <div className="mt-0.5 h-7 w-7 rounded-lg bg-emerald-500/10 grid place-items-center">{icon}</div>
    <div>
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-slate-400">{desc}</p>
    </div>
  </div>
);
