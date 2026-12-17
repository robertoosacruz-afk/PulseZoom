import { useState } from "react";
import { Plus, Trash2, Pencil, Check, Lock, Unlock, Zap, Search } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { STATE, fmtD, inputCls } from "@/components/launcher/shared";

const sel = "h-9 rounded-md bg-[#0A0D14] border border-white/[0.08] px-2 text-sm";

// TV Boxes: code/MAC, layout, revenda, Gestão client; activate with credits, block / unblock / free even overdue.
export function DevicesSection({ devices, layouts, resellers, clients, onChanged }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const save = async () => {
    try {
      const body = { code: d.code || "", name: d.name || "", layout_id: d.layout_id || null, reseller_id: d.reseller_id || null, gestao_client_id: d.gestao_client_id || null, notes: d.notes || "" };
      d.id ? await api.put(`/launcher/devices/${d.id}`, body) : await api.post("/launcher/devices", body);
      toast.success("Aparelho salvo"); setD(null); onChanged();
    } catch (e) { toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Informe o código do aparelho (mín. 3 caracteres)"); }
  };
  const act = async (dev, path, body) => {
    try { await api.post(`/launcher/devices/${dev.id}/${path}`, body); toast.success("Feito"); onChanged(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível"); }
  };
  const remove = async (dev) => { if (window.confirm(`Excluir o aparelho ${dev.code}?`)) { await api.delete(`/launcher/devices/${dev.id}`); onChanged(); } };
  const list = devices.filter((x) => !q || `${x.code} ${x.name} ${x.client_name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section data-testid="lb-section-devices" className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <h2 className="text-base md:text-lg font-bold">Gerenciar dispositivos/clientes <span className="text-xs text-slate-500 font-normal">({devices.length})</span></h2>
        <div className="flex gap-2">
          <div className="relative"><Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" /><input data-testid="lb-device-search" className={`${inputCls} pl-8 w-48`} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Button data-testid="lb-add-device" size="sm" onClick={() => setD({})} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1" /> Novo aparelho</Button>
        </div>
      </div>
      {d && (
        <div data-testid="lb-device-form" className="grid sm:grid-cols-2 gap-2 rounded-xl border border-emerald-500/20 p-3">
          <input data-testid="lb-device-code" className={inputCls} placeholder="Código ou MAC da TV Box" value={d.code || ""} onChange={(e) => setD({ ...d, code: e.target.value })} />
          <input data-testid="lb-device-name" className={inputCls} placeholder="Nome (ex.: TV da sala)" value={d.name || ""} onChange={(e) => setD({ ...d, name: e.target.value })} />
          <select data-testid="lb-device-layout" className={sel} value={d.layout_id || ""} onChange={(e) => setD({ ...d, layout_id: e.target.value })}><option value="">Sem layout</option>{layouts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <select data-testid="lb-device-client" className={sel} value={d.gestao_client_id || ""} onChange={(e) => setD({ ...d, gestao_client_id: e.target.value })}><option value="">Cliente da Gestão (opcional)</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select data-testid="lb-device-reseller" className={sel} value={d.reseller_id || ""} onChange={(e) => setD({ ...d, reseller_id: e.target.value })}><option value="">Minha carteira (sem revenda)</option>{resellers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <input data-testid="lb-device-notes" className={inputCls} placeholder="Observação" value={d.notes || ""} onChange={(e) => setD({ ...d, notes: e.target.value })} />
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button data-testid="lb-device-cancel" size="sm" variant="ghost" onClick={() => setD(null)}>Cancelar</Button>
            <Button data-testid="lb-device-save" size="sm" onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Check className="h-4 w-4 mr-1" /> Salvar</Button>
          </div>
        </div>
      )}
      <div className="space-y-2">
        {list.map((x) => {
          const [label, cls] = STATE[x.state];
          return (
            <div key={x.id} data-testid={`lb-device-${x.id}`} className="rounded-xl border border-white/[0.06] bg-[#0A0D14] p-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[200px]">
                <p className="text-sm font-semibold font-mono">{x.code} {x.name && <span className="font-sans font-normal text-slate-400">· {x.name}</span>}</p>
                <p className="text-[11px] text-slate-500">{layouts.find((l) => l.id === x.layout_id)?.name || "Sem layout"} · vence {fmtD(x.expires_at)}{x.client_name ? ` · ${x.client_name}` : ""}{x.keep_unlocked ? " · liberado mesmo vencido" : ""}</p>
              </div>
              <span data-testid={`lb-device-state-${x.id}`} className={`text-[11px] px-2 py-0.5 rounded-full border ${cls}`}>{label}</span>
              <div className="flex flex-wrap gap-1">
                <Button data-testid={`lb-device-activate-annual-${x.id}`} size="sm" variant="outline" onClick={() => act(x, "activate", { plan: "annual" })} className="h-8 border-white/10 bg-transparent text-xs"><Zap className="h-3.5 w-3.5 mr-1" /> +1 ano</Button>
                <Button data-testid={`lb-device-activate-2y-${x.id}`} size="sm" variant="outline" onClick={() => act(x, "activate", { plan: "two_years" })} className="h-8 border-white/10 bg-transparent text-xs">+2 anos</Button>
                {x.state === "blocked"
                  ? <Button data-testid={`lb-device-unblock-${x.id}`} size="sm" variant="outline" onClick={() => act(x, "unblock")} className="h-8 border-emerald-500/30 text-emerald-300 bg-transparent text-xs"><Unlock className="h-3.5 w-3.5 mr-1" /> Desbloquear</Button>
                  : <Button data-testid={`lb-device-block-${x.id}`} size="sm" variant="outline" onClick={() => act(x, "block")} className="h-8 border-rose-500/30 text-rose-300 bg-transparent text-xs"><Lock className="h-3.5 w-3.5 mr-1" /> Bloquear</Button>}
                {x.state === "expired" && <Button data-testid={`lb-device-keep-${x.id}`} size="sm" variant="outline" onClick={() => act(x, "keep_unlocked")} className="h-8 border-emerald-500/30 text-emerald-300 bg-transparent text-xs">Liberar mesmo vencido</Button>}
                <button data-testid={`lb-device-edit-${x.id}`} onClick={() => setD({ ...x })} className="p-1.5 text-slate-400 hover:text-slate-200"><Pencil className="h-4 w-4" /></button>
                <button data-testid={`lb-device-delete-${x.id}`} onClick={() => remove(x)} className="p-1.5 text-slate-400 hover:text-rose-400"><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
          );
        })}
        {list.length === 0 && <p className="text-xs text-slate-600">Nenhum aparelho.</p>}
      </div>
    </section>
  );
}
