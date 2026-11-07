import { AlertTriangle, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";

export function SessionError() {
  const { refresh, logout } = useAuth();
  return (
    <div data-testid="session-error-screen" className="min-h-screen bg-[#0A0D14] text-slate-100 grid place-items-center p-6">
      <div className="w-full max-w-sm bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-8 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-400 mx-auto" />
        <h1 className="mt-4 text-xl font-bold">Não foi possível carregar sua conta</h1>
        <p className="mt-2 text-sm text-slate-400">Verifique sua conexão e tente novamente.</p>
        <div className="mt-6 flex gap-2 justify-center">
          <Button data-testid="session-retry-btn" onClick={refresh} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Tentar novamente</Button>
          <Button data-testid="session-logout-btn" variant="outline" onClick={logout} className="bg-transparent border-white/[0.12]"><LogOut className="h-4 w-4 mr-2" /> Sair</Button>
        </div>
      </div>
    </div>
  );
}
