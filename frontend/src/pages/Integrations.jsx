import { useEffect, useState } from "react";
import { Plug, Plus, RefreshCw, Pencil, Trash2, Coins, ShieldBan, Clock } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { IntegrationDialog } from "@/components/IntegrationDialog";

const ABOUT = {
  sigma: "Renova ao dar baixa, bloqueia quem venceu e mostra seu saldo de créditos.",
  warez: "Use a API Key (wz_...) criada em Integrações no painel Warez. Renova, bloqueia e desbloqueia.",
  uniplay: "Use só o domínio da franquia, a mesma URL que você abre o painel.",
  fastplay: "Token e Secret ficam no painel Fast, na área de API.",
};

function IntegrationRow({ i, onEdit, onDelete, onCheck, checking, onToggle }) {
  const st = i.status || {};
  return (
    <div data-testid={`integration-${i.id}`} className={`rounded-xl border border-white/[0.07] bg-[#0A0D14] p-3 flex flex-wrap items-center gap-3 transition-opacity ${i.enabled ? "" : "opacity-60"}`}>
      <div className="min-w-0 flex-1">
        <p data-testid={`integration-name-${i.id}`} className="text-sm font-semibold truncate">{i.name}</p>
        <p className="text-[11px] text-slate-500 truncate">{i.url || i.username || i.token_hint}{i.clients ? ` · ${i.clients} cliente(s) ligado(s)` : ""}{i.block_late ? " · bloqueia vencidos" : ""}</p>
        {!i.enabled ? (
          <p data-testid={`integration-status-${i.id}`} className="text-[11px] text-slate-400 mt-1">Desativada: não renova, não bloqueia e não desbloqueia ninguém.</p>
        ) : !i.live ? (
          <p data-testid={`integration-status-${i.id}`} className="text-[11px] text-amber-300 mt-1 flex items-center gap-1"><Clock className="h-3 w-3" /> Dados salvos. A conexão automática com este painel ainda está sendo preparada.</p>
        ) : st.ok ? (
          <p data-testid={`integration-status-${i.id}`} className="text-[11px] text-emerald-300 mt-1 flex items-center gap-1"><Coins className="h-3 w-3" /> Conectado{st.credits != null && <> · saldo: <b data-testid={`integration-credits-${i.id}`}>{st.credits}</b> créditos</>}</p>
        ) : (
          <p data-testid={`integration-status-${i.id}`} className="text-[11px] text-rose-300 mt-1 flex items-center gap-1"><ShieldBan className="h-3 w-3" /> {st.error || "Ainda não conectado"}</p>
        )}
      </div>
      <div className="flex items-center gap-1">
        <label className="flex items-center gap-1.5 text-[11px] text-slate-400 mr-1">
          <Switch data-testid={`integration-toggle-${i.id}`} checked={i.enabled} onCheckedChange={(v) => onToggle(i, v)} />
          <span data-testid={`integration-toggle-label-${i.id}`}>{i.enabled ? "Ativa" : "Desativada"}</span>
        </label>
        {i.live && i.enabled && <Button data-testid={`integration-check-${i.id}`} size="sm" variant="ghost" disabled={checking} onClick={() => onCheck(i)} className="text-slate-300"><RefreshCw className={`h-3.5 w-3.5 mr-1 ${checking ? "animate-spin" : ""}`} /> Saldo</Button>}
        <Button data-testid={`integration-edit-${i.id}`} size="icon" variant="ghost" onClick={() => onEdit(i)} className="h-8 w-8 text-slate-400"><Pencil className="h-3.5 w-3.5" /></Button>
        <Button data-testid={`integration-delete-${i.id}`} size="icon" variant="ghost" onClick={() => onDelete(i)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
    </div>
  );
}

export default function Integrations() {
  const [data, setData] = useState({ kinds: {}, items: [] });
  const [draft, setDraft] = useState(null);
  const [checking, setChecking] = useState(null);
  const load = () => api.get("/integrations").then((r) => setData(r.data)).catch(() => {});
  useEffect(() => { load(); }, []);
  const check = async (i) => {
    setChecking(i.id);
    try { const r = await api.post(`/integrations/${i.id}/check`); r.data.ok ? toast.success(r.data.credits != null ? `Saldo: ${r.data.credits} créditos` : "Conectado") : toast.error(r.data.error); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível consultar"); }
    finally { setChecking(null); }
  };
  const toggle = async (i, on) => {
    try { await api.put(`/integrations/${i.id}/enabled`, { on }); toast.success(on ? "Integração ativada" : "Integração desativada"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível alterar"); }
  };
  const remove = async (i) => {
    if (!window.confirm(`Excluir a integração ${i.name}? Os clientes ligados a ela ficam sem painel.`)) return;
    await api.delete(`/integrations/${i.id}`);
    toast("Integração excluída");
    load();
  };
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold">Painéis IPTV</p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight flex items-center gap-3"><Plug className="h-8 w-8 text-emerald-400" /> Integração</h1>
          <p className="text-sm text-slate-400 mt-2">Conecte seus painéis. Na ficha do cliente (Gestão → Clientes) você liga o usuário dele ao painel: ao dar baixa na mensalidade ele é renovado sozinho.</p>
        </div>
        {Object.entries(data.kinds).map(([kind, label]) => {
          const list = data.items.filter((i) => i.kind === kind);
          return (
            <section key={kind} data-testid={`integration-section-${kind}`} className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base md:text-lg font-bold">Integrações {label}</h2>
                  <p className="text-xs text-slate-500">{ABOUT[kind]}</p>
                </div>
                <Button data-testid={`integration-add-${kind}`} size="sm" onClick={() => setDraft({ kind })} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold shrink-0">
                  <Plus className="h-4 w-4 mr-1" /> Adicionar
                </Button>
              </div>
              {list.length === 0 ? <p className="text-xs text-slate-600 py-2">Nenhuma integração {label} configurada.</p>
                : list.map((i) => <IntegrationRow key={i.id} i={i} onEdit={setDraft} onDelete={remove} onCheck={check} checking={checking === i.id} onToggle={toggle} />)}
            </section>
          );
        })}
      </div>
      <IntegrationDialog draft={draft} kinds={data.kinds} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); load(); }} />
    </div>
  );
}
