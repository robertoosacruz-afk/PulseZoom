import { SignIn, SignUp } from "@clerk/react";
import { Shield, Sparkles, Users, KeyRound } from "lucide-react";
import { usePasswordLimit } from "@/lib/usePasswordLimit";
import { motion } from "framer-motion";

export default function Login({ mode = "sign-in" }) {
  usePasswordLimit();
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
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} Pulse Zoom</p>
      </div>

      <div data-testid="auth-panel" className="flex-1 flex flex-col items-center justify-center gap-6 p-4 sm:p-12">
        <div className="lg:hidden w-full flex justify-center"><Brand /></div>
        {mode === "sign-up"
          ? <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
          : <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp />}
        <p data-testid="password-rule-hint" className="flex items-center gap-2 text-xs text-slate-400">
          <KeyRound className="h-3.5 w-3.5 text-emerald-400" /> A senha deve ter de 8 a 10 caracteres.
        </p>
      </div>
    </div>
  );
}

const Brand = () => (
  <img data-testid="login-logo" src="/pulse-zoom-logo.jpg" alt="Pulse Zoom"
    className="w-full max-w-[360px] rounded-xl border border-white/[0.08] shadow-[0_0_40px_rgba(59,130,246,0.25)]" />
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
