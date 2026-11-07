import { Button } from "@/components/ui/button";
import { MessageSquare, Shield, Sparkles, Users, LogIn } from "lucide-react";
import { motion } from "framer-motion";

export default function Login() {
  const loginWithEmergent = () => {
    const callback = `${window.location.origin}/auth/callback`;
    window.location.assign(
      `https://auth.emergentagent.com/?redirect=${encodeURIComponent(callback)}`
    );
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#0A0D14] text-slate-100">
      {/* Left panel: brand & benefits */}
      <div className="lg:w-1/2 relative overflow-hidden bg-grid flex flex-col justify-between p-8 sm:p-12 border-b lg:border-b-0 lg:border-r border-white/[0.06]">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 grid place-items-center">
            <MessageSquare className="h-5 w-5 text-emerald-400" />
          </div>
          <div>
            <p className="font-extrabold tracking-tight text-lg">ZapFlow</p>
            <p className="text-xs text-slate-400 -mt-0.5">Multi-Atendimento WhatsApp</p>
          </div>
        </div>

        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="max-w-md">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight">
            Um número, <span className="text-emerald-400">toda a equipe</span> no mesmo lugar.
          </h1>
          <p className="mt-4 text-slate-400 leading-relaxed">
            Conecte seu WhatsApp via QR Code e atenda em time: atribua conversas, deixe notas internas, use respostas rápidas e receba sugestões de IA em português.
          </p>

          <div className="mt-8 grid gap-3">
            <Feature icon={<Users className="h-4 w-4 text-emerald-400" />} title="Caixa compartilhada" desc="Todo o time no mesmo inbox com atribuição." />
            <Feature icon={<Sparkles className="h-4 w-4 text-emerald-400" />} title="IA de respostas" desc="Sugestões contextuais com ajuste de tom." />
            <Feature icon={<Shield className="h-4 w-4 text-emerald-400" />} title="Login seguro" desc="E-mail/senha ou Google via Emergent Auth." />
          </div>
        </motion.div>

        <p className="text-xs text-slate-500">© {new Date().getFullYear()} ZapFlow</p>
      </div>

      {/* Right panel: auth card */}
      <div className="lg:w-1/2 flex items-center justify-center p-8 sm:p-12">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}
          className="w-full max-w-md bg-[#111622]/90 backdrop-blur border border-white/[0.08] rounded-2xl shadow-2xl p-7">
          <h2 className="text-2xl font-bold tracking-tight">Entrar na sua conta</h2>
          <p className="text-sm text-slate-400 mt-1">Use e-mail/senha ou sua conta Google.</p>

          <Button data-testid="login-btn" onClick={loginWithEmergent}
            className="mt-6 w-full h-12 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold rounded-xl">
            <LogIn className="h-4 w-4 mr-2" /> Entrar / Criar conta
          </Button>

          <div className="mt-6 text-xs text-slate-500 leading-relaxed">
            Ao continuar, você concorda com os termos de uso. O cadastro e a autenticação são gerenciados pelo Emergent Auth — nenhuma senha é armazenada localmente.
          </div>
        </motion.div>
      </div>
    </div>
  );
}

const Feature = ({ icon, title, desc }) => (
  <div className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-[#111622]/60 p-3">
    <div className="mt-0.5 h-7 w-7 rounded-lg bg-emerald-500/10 grid place-items-center">{icon}</div>
    <div>
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-slate-400">{desc}</p>
    </div>
  </div>
);
