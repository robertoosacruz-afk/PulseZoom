import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, Ban, ShieldCheck, ShieldOff, RotateCcw, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";

const STATUS = { pending: ["Aguardando", "border-amber-500/40 text-amber-300"], blocked: ["Bloqueado", "border-rose-500/40 text-rose-300"], approved: ["Liberado", "border-emerald-500/40 text-emerald-300"] };

function UserRow({ u, me, onChange }) {
  const call = async (path, body, msg) => {
    try {
      await api.post(`/admin/users/${u.id}/${path}`, body);
      toast.success(msg);
      onChange();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Não foi possível alterar");
    }
  };
  const self = u.id === me.id;
  const [label, cls] = STATUS[u.status];
  return (
    <div data-testid={`access-row-${u.email}`} className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-white/[0.05] last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold truncate">{u.name || u.email} {self && <span className="text-xs text-slate-500">(você)</span>}</p>
        <p className="text-xs text-slate-400 truncate">{u.email}</p>
      </div>
      <Badge variant="outline" data-testid={`access-status-${u.email}`} className={cls}>{label}</Badge>
      {u.role === "admin" && <Badge variant="outline" className="border-cyan-500/40 text-cyan-300">Admin</Badge>}
      {!self && (
        <div className="flex gap-1.5">
          {u.status !== "approved" && (
            <Button size="sm" data-testid={`approve-${u.email}`} onClick={() => call("status", { status: "approved" }, "Acesso liberado")}
              className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">
              {u.status === "blocked" ? <RotateCcw className="h-3.5 w-3.5 mr-1" /> : <Check className="h-3.5 w-3.5 mr-1" />}
              {u.status === "blocked" ? "Desbloquear" : "Aprovar"}
            </Button>
          )}
          {u.status !== "blocked" && (
            <Button size="sm" variant="outline" data-testid={`block-${u.email}`} onClick={() => call("status", { status: "blocked" }, "Acesso bloqueado")}
              className="h-8 bg-transparent border-rose-500/40 text-rose-300 hover:bg-rose-500/10 hover:text-rose-200">
              <Ban className="h-3.5 w-3.5 mr-1" /> {u.status === "pending" ? "Recusar" : "Bloquear"}
            </Button>
          )}
          {u.status === "approved" && (
            <Button size="sm" variant="ghost" data-testid={`role-${u.email}`}
              onClick={() => call("role", { role: u.role === "admin" ? "member" : "admin" }, u.role === "admin" ? "Agora é atendente" : "Agora é administrador")}
              className="h-8 text-xs text-slate-300">
              {u.role === "admin" ? <ShieldOff className="h-3.5 w-3.5 mr-1" /> : <ShieldCheck className="h-3.5 w-3.5 mr-1" />}
              {u.role === "admin" ? "Tirar admin" : "Tornar admin"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function AccessManager({ onChange }) {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const load = async () => {
    try {
      setUsers((await api.get("/admin/users")).data);
      onChange?.();
    } catch {
      toast.error("Não foi possível carregar os cadastros");
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  const pending = users.filter((u) => u.status === "pending");

  return (
    <section data-testid="access-manager" className="mt-8 bg-[#111622]/90 border border-white/[0.08] rounded-2xl overflow-hidden">
      <div className="px-4 py-4 border-b border-white/[0.06] flex items-center gap-2">
        <UserCheck className="h-4 w-4 text-emerald-400" />
        <h2 className="font-semibold">Controle de acesso</h2>
        {pending.length > 0 && <span data-testid="pending-count" className="ml-1 text-[11px] bg-amber-500 text-amber-950 font-bold rounded-full px-2">{pending.length} aguardando</span>}
        <span className="ml-auto text-xs text-slate-500">Só administradores veem esta área</span>
      </div>
      {[...pending, ...users.filter((u) => u.status !== "pending")].map((u) => <UserRow key={u.id} u={u} me={user} onChange={load} />)}
    </section>
  );
}
