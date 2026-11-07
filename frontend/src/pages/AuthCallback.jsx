import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Loader2 } from "lucide-react";

export default function AuthCallback() {
  const once = useRef(false);
  const nav = useNavigate();
  const { setUser } = useAuth();
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const sessionId = params.get("session_id");
    if (!sessionId) { nav("/login"); return; }
    api.post("/auth/session", { session_id: sessionId })
      .then((r) => {
        setUser(r.data);
        window.history.replaceState({}, "", "/");
        nav("/");
      })
      .catch(() => nav("/login"));
  }, [nav, setUser]);
  return (
    <div className="min-h-screen grid place-items-center bg-[#0A0D14] text-slate-200">
      <div className="flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
        <span className="text-sm">Finalizando autenticação…</span>
      </div>
    </div>
  );
}
