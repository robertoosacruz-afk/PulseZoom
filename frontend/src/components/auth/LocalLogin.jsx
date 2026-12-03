import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const errText = (e) => {
  const d = e.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg || "").join(" ") || "Confira os dados.";
  return e.message || "Não foi possível entrar.";
};

// E-mail + senha login for self-hosted installs.
export function LocalLogin({ mode }) {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const signUp = mode === "sign-up";
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await api.post(`/auth/local/${signUp ? "register" : "login"}`, signUp ? f : { email: f.email, password: f.password });
      signIn(r.data.token);
      navigate("/", { replace: true });
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  const field = (k, label, type = "text", extra = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`local-${k}`} className="text-xs text-slate-300">{label}</Label>
      <Input id={`local-${k}`} data-testid={`local-${k}-input`} type={type} required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}
        className="h-11 bg-[#1A2130] border-white/[0.08]" {...extra} />
    </div>
  );

  return (
    <form data-testid="local-login-form" onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#111622] p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{signUp ? "Criar conta" : "Entrar"}</h2>
        <p className="text-xs text-slate-400 mt-1">{signUp ? "O administrador libera o seu acesso depois do cadastro." : "Use o e-mail e a senha cadastrados."}</p>
      </div>
      {signUp && field("name", "Seu nome")}
      {field("email", "E-mail", "email", { autoComplete: "email" })}
      {field("password", "Senha", "password", { autoComplete: signUp ? "new-password" : "current-password", minLength: signUp ? 8 : undefined })}
      {error && <p data-testid="local-login-error" className="text-xs text-rose-300">{error}</p>}
      <Button data-testid="local-login-submit" type="submit" disabled={busy} className="w-full h-11 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : signUp ? <><UserPlus className="h-4 w-4 mr-2" /> Criar conta</> : <><LogIn className="h-4 w-4 mr-2" /> Entrar</>}
      </Button>
      <button type="button" data-testid="local-login-switch" onClick={() => navigate(signUp ? "/sign-in" : "/sign-up")}
        className="w-full text-xs text-slate-400 hover:text-emerald-300">
        {signUp ? "Já tem conta? Entrar" : "Não tem conta? Criar cadastro"}
      </button>
      {!signUp && <p className="text-[11px] text-slate-500 text-center">Esqueceu a senha? Peça ao administrador para definir uma nova.</p>}
    </form>
  );
}
