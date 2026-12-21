import { useEffect, useState } from "react";
import { api, photoUrl } from "@/lib/api";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { AccessManager } from "@/components/AccessManager";

export default function Team() {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const loadTeam = () => api.get("/team").then((r) => setMembers(r.data));
  useEffect(() => { loadTeam(); }, []);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 sm:px-10 py-10">
        <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Operação</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Equipe de atendimento</h1>
        <p className="text-sm text-slate-400 mt-2">Administradores e atendentes com acesso ao número compartilhado da empresa.</p>

        {user?.role === "admin" && <AccessManager onChange={loadTeam} />}

        <div className="mt-8 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...members].sort((a, b) => (a.role === "admin" ? 0 : 1) - (b.role === "admin" ? 0 : 1)).map((m) => (
            <div key={m.id} data-testid={`team-${m.email}`} className={`bg-[#111622]/90 border rounded-xl p-5 ${m.role === "admin" ? "border-cyan-500/30" : "border-white/[0.08]"}`}>
              <div className="flex items-center gap-3">
                <Avatar className="h-12 w-12">
                  <AvatarImage src={photoUrl(m.picture)} />
                  <AvatarFallback className="bg-emerald-500/20 text-emerald-300">
                    {(m.name || m.email).slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{m.name || m.email}</p>
                  <p className="text-xs text-slate-400 truncate">{m.email}</p>
                </div>
                <span className={`h-2 w-2 rounded-full ${m.available ? "bg-emerald-500 pulse-dot" : "bg-slate-600"}`} title={m.available ? "Disponível" : "Indisponível"} />
              </div>
              <div className="mt-4 text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Users className="h-3 w-3" /> <span data-testid={`team-role-${m.email}`} className={m.role === "admin" ? "text-cyan-300 font-semibold" : ""}>{m.role === "admin" ? "Administrador" : "Atendente"}</span> · <span data-testid={`team-availability-${m.email}`} className={m.available ? "text-emerald-400" : ""}>{m.available ? "Disponível" : "Indisponível"}</span>
              </div>
            </div>
          ))}
          {members.length === 0 && <p className="text-sm text-slate-500">Nenhum atendente conectado ainda.</p>}
        </div>
      </div>
    </div>
  );
}
