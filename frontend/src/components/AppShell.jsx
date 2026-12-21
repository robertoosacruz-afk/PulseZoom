import { TrialBanner } from "@/components/TrialBanner";
import { OnboardingChecklist } from "@/components/OnboardingChecklist";
import { NavLink, useNavigate } from "react-router-dom";
import { useState } from "react";
import { MessageSquare, QrCode, Zap, BarChart2, Users, LogOut, Settings, BookUser, Server, PenLine, Link2, Download, GraduationCap, BookOpen, Building2, ImageIcon } from "lucide-react";
import { useInstallPrompt } from "@/lib/useInstallPrompt";
import { SignatureDialog } from "@/components/SignatureDialog";
import { PasswordDialog } from "@/components/PasswordDialog";
import { useBrand } from "@/context/BrandContext";
import { KeyRound, PackageCheck, Store, Plug, Tv } from "lucide-react";
import { WhatsNew } from "@/components/WhatsNew";
import { useAuth } from "@/context/AuthContext";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import { api, API, photoUrl } from "@/lib/api";
import { toast } from "sonner";

const nav = [
  { to: "/", label: "Atendimentos", icon: MessageSquare, testId: "nav-inbox" },
  { to: "/gestao", label: "Gestão", icon: Store, testId: "nav-gestao" },
  { to: "/clientes", label: "Clientes", icon: BookUser, testId: "nav-clientes" },
  { to: "/conexao", label: "Conexão", icon: QrCode, testId: "nav-conexao" },
  { to: "/respostas", label: "Respostas", icon: Zap, testId: "nav-respostas" },
  { to: "/metricas", label: "Métricas", icon: BarChart2, testId: "nav-metricas" },
  { to: "/equipe", label: "Equipe", icon: Users, testId: "nav-equipe" },
  { to: "/configuracoes", label: "Configurações", icon: Settings, testId: "nav-configuracoes" },
  { to: "/servidores", label: "Servidores", icon: Server, testId: "nav-servidores" },
  { to: "/links", label: "Links úteis", icon: Link2, testId: "nav-links" },
  { to: "/treinamentos", label: "Treinamentos", icon: GraduationCap, testId: "nav-lessons" },
  { to: "/tutorial", label: "Tutorial", icon: BookOpen, testId: "nav-tutorial" },
  { to: "/banners", label: "Banners", icon: ImageIcon, testId: "nav-banners" },
  { to: "/integracao", label: "Integração", icon: Plug, testId: "nav-integracao" },
  { to: "/launcher-box", label: "Launcher Box", icon: Tv, testId: "nav-launcher-box" },
];

import { WaReconnectBanner } from "@/components/WaReconnectBanner";
import { OutageBanner } from "@/components/OutageBanner";
import { WaitAlertWatcher } from "@/components/WaitAlertWatcher";
import { NewClientWatcher } from "@/components/NewClientWatcher";
import { GoalBadge } from "@/components/GoalBadge";
import { PushToggle } from "@/components/PushToggle";
import { AppBadge } from "@/components/AppBadge";

export default function AppShell({ children }) {
  const { canInstall, install } = useInstallPrompt();
  const { user, setUser, logout, mode } = useAuth();
  const brand = useBrand();
  const [pwOpen, setPwOpen] = useState(false);
  const navigate = useNavigate();
  const [sigOpen, setSigOpen] = useState(false);
  const onLogout = async () => { await logout(); navigate("/sign-in"); };
  const toggleAvailable = async (available) => {
    try {
      const r = await api.post("/me/availability", { available });
      setUser(r.data);
      toast(available ? "Você está disponível para novas conversas" : "Você não receberá novas conversas automáticas");
    } catch {
      toast.error("Não foi possível mudar sua disponibilidade");
    }
  };

  return (
    <div className="h-screen w-screen flex bg-[#0A0D14] text-slate-100 overflow-hidden">
      {/* Side nav */}
      <aside className="w-16 md:w-60 shrink-0 h-full border-r border-white/[0.06] bg-[#0A0D14] flex flex-col">
        <div className="h-16 md:h-auto px-3 md:p-4 flex items-center border-b border-white/[0.06]">
          {user?.company_logo_id ? (
            <img data-testid="sidebar-logo" src={`${API}/media/${user.company_logo_id}`} alt={user.company_name || brand.name}
              className="h-10 w-10 md:h-auto md:w-full md:aspect-[1715/624] rounded-lg object-contain border border-white/[0.08] bg-black/20" />
          ) : (
            <img data-testid="sidebar-logo" src={brand.logo} alt={brand.name}
              className={`h-10 w-10 md:h-auto md:w-full md:aspect-[1715/624] rounded-lg md:object-contain border border-white/[0.08] ${brand.custom ? "object-contain" : "object-cover object-[12%_50%]"}`} />
          )}
        </div>
        <nav className="flex-1 min-h-0 overflow-y-auto py-3 px-2 space-y-1">
          {[...nav, ...(user?.role === "admin" && user?.full_edition ? [{ to: "/versoes", label: "Versões e clientes", icon: PackageCheck, testId: "nav-versoes" }, { to: "/empresas", label: "Empresas assinantes", icon: Building2, testId: "nav-empresas" }] : []),
            ...(user?.role === "admin" && user?.is_reseller ? [{ to: "/revenda", label: "Minha revenda", icon: Building2, testId: "nav-revenda" }] : [])].map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === "/"} data-testid={item.testId}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? "bg-emerald-500/10 text-white border-l-2 border-emerald-500 pl-[10px]"
                    : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                }`
              }>
              <item.icon className="h-4 w-4" />
              <span className="hidden md:inline">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="p-2 border-t border-white/[0.06]">
          {canInstall && (
            <button data-testid="install-app-btn" onClick={async () => { if (await install()) toast.success(`${brand.name} instalado na tela inicial`); }}
              title={`Instalar o ${brand.name} como aplicativo`}
              className="w-full flex items-center justify-center md:justify-start gap-2 px-2 py-2 mb-1 rounded-lg text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 transition-colors">
              <Download className="h-4 w-4 shrink-0" /><span className="hidden md:inline">Instalar app</span>
            </button>
          )}
          <GoalBadge />
          <PushToggle />
          <AppBadge />
          <label className="flex items-center justify-between gap-2 px-2 py-2 rounded-lg hover:bg-white/[0.03] cursor-pointer" title="Disponível para receber conversas novas">
            <span className="hidden md:inline text-xs text-slate-400">Disponível</span>
            <Switch data-testid="availability-toggle" checked={user?.available !== false} onCheckedChange={toggleAvailable} className="scale-90" />
          </label>
          <div className="flex items-center gap-2 px-2 py-2 rounded-lg">
            <button onClick={() => setSigOpen(true)} data-testid="profile-avatar-btn" title="Minha foto e nome no WhatsApp" className="relative shrink-0 rounded-full">
            <PenLine className="md:hidden absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 p-0.5 rounded-full bg-emerald-500 text-emerald-950 z-10" />
            <Avatar className="h-8 w-8">
              <AvatarImage src={photoUrl(user?.picture)} />
              <AvatarFallback className="bg-emerald-500/20 text-emerald-300 text-xs">
                {(user?.name || user?.email || "?").slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            </button>
            <div className="hidden md:block min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">{user?.name || user?.email}</p>
              <button data-testid="edit-signature-btn" onClick={() => setSigOpen(true)} title="Editar o nome que o cliente vê no WhatsApp"
                className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-emerald-300 max-w-full">
                <PenLine className="h-3 w-3 shrink-0" /><span className="truncate">WhatsApp: {user?.signature_name}</span>
              </button>
            </div>
            {mode === "local" && (
              <button data-testid="change-password-btn" onClick={() => setPwOpen(true)} title="Trocar minha senha"
                className="hidden md:block p-1.5 rounded-md text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10">
                <KeyRound className="h-4 w-4" />
              </button>
            )}
            <button data-testid="logout-btn" onClick={onLogout}
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
      <SignatureDialog open={sigOpen} onOpenChange={setSigOpen} />
      <WaitAlertWatcher />
      <NewClientWatcher />
      {mode === "local" && <PasswordDialog open={pwOpen} onOpenChange={setPwOpen} />}
      {mode === "local" && user?.role === "admin" && <WhatsNew />}

      <main className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">
        <TrialBanner />
        <WaReconnectBanner />
        <OutageBanner />
        <div className="flex-1 min-h-0">{children}</div>
        <OnboardingChecklist />
      </main>
    </div>
  );
}
