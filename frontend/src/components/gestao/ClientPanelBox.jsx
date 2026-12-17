import { useEffect, useState } from "react";
import { RefreshCw, Lock, Unlock, Plug } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Client sheet: links the client's panel username to an integration and runs renew / block / unblock (even overdue).
export function ClientPanelBox({ client, onChanged }) {
  const link = client.panel || {};
  const [items, setItems] = useState(null);
  const [iid, setIid] = useState(link.integration_id || "");
  const [user, setUser] = useState(link.username || "");
  const [busy, setBusy] = useState("");
  useEffect(() => { api.get("/integrations").then((r) => setItems(r.data.items)).catch(() => setItems([])); }, []);
  if (!items?.length) return null;
  const dirty = iid !== (link.integration_id || "") || user.trim() !== (link.username || "");
  const save = async () => {
    setBusy("save");
    try { await api.put(`/gestao/clients/${client.id}/panel`, { integration_id: iid || null, username: user }); toast.success(iid ? "Cliente ligado ao painel" : "Painel desligado"); onChanged(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
    finally { setBusy(""); }
  };
  const run = async (action) => {
    setBusy(action);
    try { const r = await api.post(`/gestao/clients/${client.id}/panel/${action}`); toast.success(r.data.message); onChanged(); }
    catch (e) { toast.error(e.response?.data?.detail || "O painel não respondeu"); }
    finally { setBusy(""); }
  };
  const last = link.last;
  return (
    <div data-testid="gclient-panel" className="rounded-xl border border-sky-400/20 bg-sky-400/[0.04] p-3 space-y-2">
      <p className="text-sm font-semibold flex items-center gap-1.5"><Plug className="h-4 w-4 text-sky-300" /> Painel IPTV</p>
      <div className="grid grid-cols-2 gap-2">
        <select data-testid="gclient-panel-integration" value={iid} onChange={(e) => setIid(e.target.value)} className="h-9 rounded-md bg-[#0A0D14] border border-white/[0.08] px-2 text-sm">
          <option value="">Sem painel</option>
          {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.kind_label})</option>)}
        </select>
        <Input data-testid="gclient-panel-username" value={user} onChange={(e) => setUser(e.target.value)} placeholder="Usuário no painel" className="h-9 bg-[#0A0D14] border-white/[0.08]" />
      </div>
      {dirty && <Button data-testid="gclient-panel-save" size="sm" disabled={!!busy} onClick={save} className="w-full bg-sky-500 hover:bg-sky-400 text-sky-950 font-semibold">Salvar ligação</Button>}
      {link.integration_id && !dirty && (
        <div className="flex flex-wrap gap-1.5">
          <Button data-testid="gclient-panel-renew" size="sm" variant="outline" disabled={!!busy} onClick={() => run("renew")} className="border-white/[0.1] bg-transparent"><RefreshCw className={`h-3.5 w-3.5 mr-1 ${busy === "renew" ? "animate-spin" : ""}`} /> Renovar</Button>
          <Button data-testid="gclient-panel-block" size="sm" variant="outline" disabled={!!busy} onClick={() => run("block")} className="border-rose-500/30 text-rose-300 bg-transparent"><Lock className="h-3.5 w-3.5 mr-1" /> Bloquear</Button>
          <Button data-testid="gclient-panel-unblock" size="sm" variant="outline" disabled={!!busy} onClick={() => run("unblock")} className="border-emerald-500/30 text-emerald-300 bg-transparent"><Unlock className="h-3.5 w-3.5 mr-1" /> Desbloquear mesmo vencido</Button>
        </div>
      )}
      {link.keep_unlocked && <p data-testid="gclient-panel-kept" className="text-[11px] text-emerald-300">Liberado mesmo vencido: não será bloqueado até a próxima baixa.</p>}
      {last && <p data-testid="gclient-panel-last" className={`text-[11px] ${last.ok ? "text-slate-400" : "text-rose-300"}`}>Última ação: {last.msg}</p>}
    </div>
  );
}
