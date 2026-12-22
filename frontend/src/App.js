import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import AppShell from "@/components/AppShell";
import Login from "@/pages/Login";
import Inbox from "@/pages/Inbox";
import QRConnection from "@/pages/QRConnection";
import QuickReplies from "@/pages/QuickReplies";
import Metrics from "@/pages/Metrics";
import Team from "@/pages/Team";
import Settings from "@/pages/Settings";
import Contacts from "@/pages/Contacts";
import Servers from "@/pages/Servers";
import Links from "@/pages/Links";
import Integrations from "@/pages/Integrations";
import LauncherBox from "@/pages/LauncherBox";
import LauncherReseller from "@/pages/LauncherReseller";
import LauncherClient from "@/pages/LauncherClient";
import TvScreen from "@/pages/TvScreen";
import Lessons from "@/pages/Lessons";
import Banners from "@/pages/Banners";
import Tutorial from "@/pages/Tutorial";
import Signup from "@/pages/saas/Signup";
import SignupThanks from "@/pages/saas/SignupThanks";
import Companies from "@/pages/saas/Companies";
import Reseller from "@/pages/saas/Reseller";
import Gestao from "./pages/Gestao";
import GClients from "./pages/gestao/GClients";
import GProducts from "./pages/gestao/GProducts";
import GSales from "./pages/gestao/GSales";
import GFinance from "./pages/gestao/GFinance";
import GQuotes from "./pages/gestao/GQuotes";
import GCash from "./pages/gestao/GCash";
import GExpenses from "./pages/gestao/GExpenses";
import GImport from "./pages/gestao/GImport";
import Releases from "@/pages/Releases";
import PendingApproval from "@/pages/PendingApproval";
import SubscriptionBlocked from "@/pages/saas/SubscriptionBlocked";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import { SessionError } from "@/pages/SessionError";
import { BrandProvider } from "@/context/BrandContext";

function Protected({ children, bare }) {
  const { user, error } = useAuth();
  if (error) return <SessionError />;
  if (user === undefined)
    return (
      <div data-testid="page-loader" className="min-h-screen grid place-items-center bg-[#0A0D14] text-slate-200">
        <img src="/pz-logo-p.png" alt="Carregando" className="pz-loader h-16 w-16 rounded-2xl" />
      </div>
    );
  if (!user) return <Navigate to="/sign-in" replace />;
  if (user.status === "pending" || user.status === "blocked") return <PendingApproval />;
  if (!user.platform_owner && !["trial", "active"].includes(user.company_status)) return <SubscriptionBlocked />;
  return bare ? children : <AppShell>{children}</AppShell>;
}

function PublicOnly({ children }) {
  const { user, error } = useAuth();
  if (error) return <SessionError />;
  if (user === undefined) return null;
  if (user) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <BrandProvider>
      <ClerkAuthProvider>
      <AuthProvider>
        <Toaster theme="dark" position="top-center" richColors />
        <Routes>
          <Route path="/sign-in/*" element={<PublicOnly><Login mode="sign-in" /></PublicOnly>} />
          <Route path="/sign-up/*" element={<PublicOnly><Login mode="sign-up" /></PublicOnly>} />
          <Route path="/login" element={<Navigate to="/sign-in" replace />} />
          <Route path="/assinar" element={<Signup />} />
          <Route path="/revenda-tv" element={<LauncherReseller />} />
          <Route path="/cliente" element={<LauncherClient />} />
          <Route path="/tv/:company" element={<TvScreen />} />
          <Route path="/assinar/obrigado" element={<SignupThanks />} />
          <Route path="/assinatura" element={<SignupThanks />} />
          <Route path="/" element={<Protected><Inbox /></Protected>} />
          <Route path="/conexao" element={<Protected><QRConnection /></Protected>} />
          <Route path="/respostas" element={<Protected><QuickReplies /></Protected>} />
          <Route path="/metricas" element={<Protected><Metrics /></Protected>} />
          <Route path="/equipe" element={<Protected><Team /></Protected>} />
          <Route path="/clientes" element={<Protected><Contacts /></Protected>} />
          <Route path="/configuracoes" element={<Protected><Settings /></Protected>} />
          <Route path="/servidores" element={<Protected><Servers /></Protected>} />
          <Route path="/links" element={<Protected><Links /></Protected>} />
          <Route path="/integracao" element={<Protected><Integrations /></Protected>} />
          <Route path="/launcher" element={<Protected bare><LauncherBox /></Protected>} />
          <Route path="/launcher-box" element={<Navigate to="/launcher" replace />} />
          <Route path="/treinamentos" element={<Protected><Lessons /></Protected>} />
          <Route path="/banners" element={<Protected><Banners /></Protected>} />
          <Route path="/tutorial" element={<Protected><Tutorial /></Protected>} />
          <Route path="/gestao" element={<Protected><Gestao /></Protected>} />
          <Route path="/gestao/clientes" element={<Protected><GClients /></Protected>} />
          <Route path="/gestao/produtos" element={<Protected><GProducts /></Protected>} />
          <Route path="/gestao/vendas" element={<Protected><GSales /></Protected>} />
          <Route path="/gestao/financeiro" element={<Protected><GFinance /></Protected>} />
          <Route path="/gestao/orcamentos" element={<Protected><GQuotes /></Protected>} />
          <Route path="/gestao/caixa" element={<Protected><GCash /></Protected>} />
          <Route path="/gestao/despesas" element={<Protected><GExpenses /></Protected>} />
          <Route path="/gestao/importar" element={<Protected><GImport /></Protected>} />
          <Route path="/versoes" element={<Protected><Releases /></Protected>} />
          <Route path="/empresas" element={<Protected><Companies /></Protected>} />
          <Route path="/revenda" element={<Protected><Reseller /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
      </ClerkAuthProvider>
      </BrandProvider>
    </BrowserRouter>
  );
}
