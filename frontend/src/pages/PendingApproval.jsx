import { Clock, Ban, LogOut, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";

export default function PendingApproval() {
  const { user, logout, refresh } = useAuth();
  const blocked = user?.status === "blocked";
  const Icon = blocked ? Ban : Clock;
  return (
    <div data-testid="pending-approval-screen" className="min-h-screen bg-[#0A0D14] bg-grid text-slate-100 grid place-items-center p-6">
      <div className="w-full max-w-md bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-8 text-center shadow-2xl">
        <div className="mx-auto h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 grid place-items-center">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
        </div>
        <div className={`mx-auto mt-6 h-16 w-16 rounded-full grid place-items-center ${blocked ? "bg-rose-500/10" : "bg-amber-500/10"}`}>
          <Icon className={`h-8 w-8 ${blocked ? "text-rose-400" : "text-amber-400"}`} />
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">{blocked ? "Acesso bloqueado" : "Cadastro em análise"}</h1>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          {blocked
            ? "O administrador bloqueou o seu acesso ao ZapFlow. Fale com o responsável da empresa."
            : "O ZapFlow é de uso exclusivo da empresa. O administrador precisa aprovar o seu cadastro antes do primeiro acesso."}
        </p>
        <p className="mt-4 text-xs text-slate-500">Conectado como <span className="text-slate-300">{user?.email}</span></p>
        <div className="mt-6 flex flex-wrap gap-2 justify-center">
          {!blocked && (
            <Button data-testid="pending-refresh-btn" onClick={refresh} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              Já fui aprovado
            </Button>
          )}
          <Button data-testid="pending-logout-btn" variant="outline" onClick={logout} className="bg-transparent border-white/[0.12]">
            <LogOut className="h-4 w-4 mr-2" /> Sair
          </Button>
        </div>
      </div>
    </div>
  );
}
