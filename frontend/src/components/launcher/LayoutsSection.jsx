import { useState } from "react";
import { Plus, Trash2, Pencil, Check, LayoutTemplate } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { ImagePick, lbImg, inputCls } from "@/components/launcher/shared";

const Chips = ({ list, chosen, onToggle, testId }) => (
  <div className="flex flex-wrap gap-1.5">
    {list.map((i) => {
      const n = chosen.indexOf(i.id);
      return (
        <button key={i.id} type="button" data-testid={`${testId}-${i.id}`} onClick={() => onToggle(i.id)}
          className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${n >= 0 ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>
          {n >= 0 && <b className="mr-1">{n + 1}</b>}{i.name}
        </button>
      );
    })}
    {list.length === 0 && <span className="text-[11px] text-slate-600">Cadastre primeiro acima.</span>}
  </div>
);

// Layout = logo + background + banners + apps in the chosen order (what the TV Box home shows).
export function LayoutsSection({ layouts, items, company, onChanged }) {
  const [d, setD] = useState(null);
  const of = (k) => items.filter((i) => i.kind === k);
  const toggle = (key) => (id) => setD((x) => ({ ...x, [key]: x[key].includes(id) ? x[key].filter((y) => y !== id) : [...x[key], id] }));
  const save = async () => {
    try {
      const body = { name: d.name || "", logo_file_id: d.logo_file_id || null, background_id: d.background_id || null, banner_ids: d.banner_ids, app_ids: d.app_ids, message: d.message || "" };
      d.id ? await api.put(`/launcher/layouts/${d.id}`, body) : await api.post("/launcher/layouts", body);
      toast.success("Layout salvo"); setD(null); onChanged();
    } catch (e) { toast.error("Dê um nome ao layout"); }
  };
  const remove = async (l) => {
    if (!window.confirm(`Excluir o layout ${l.name}? Os aparelhos com ele ficam sem layout.`)) return;
    await api.delete(`/launcher/layouts/${l.id}`); onChanged();
  };
  const bg = d && items.find((i) => i.id === d.background_id);
  return (
    <section data-testid="lb-section-layouts" className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base md:text-lg font-bold">Meus layouts <span className="text-xs text-slate-500 font-normal">({layouts.length})</span></h2>
        <Button data-testid="lb-add-layout" size="sm" onClick={() => setD({ banner_ids: [], app_ids: [] })} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1" /> Novo layout</Button>
      </div>
      {d && (
        <div data-testid="lb-layout-form" className="grid lg:grid-cols-2 gap-4 rounded-xl border border-emerald-500/20 p-3">
          <div className="space-y-3">
            <input data-testid="lb-layout-name" className={inputCls} placeholder="Nome do layout" value={d.name || ""} onChange={(e) => setD({ ...d, name: e.target.value })} />
            <div className="flex items-center gap-3"><ImagePick company={company} value={d.logo_file_id} label="Logo" testId="lb-layout-logo" onChange={(logo_file_id) => setD({ ...d, logo_file_id })} /><span className="text-[11px] text-slate-500">Logo da sua marca no topo da TV Box</span></div>
            <p className="text-xs text-slate-400">Plano de fundo</p>
            <Chips list={of("background")} chosen={d.background_id ? [d.background_id] : []} testId="lb-layout-bg" onToggle={(id) => setD({ ...d, background_id: d.background_id === id ? null : id })} />
            <p className="text-xs text-slate-400">Banners (na ordem em que tocar)</p>
            <Chips list={of("banner")} chosen={d.banner_ids} onToggle={toggle("banner_ids")} testId="lb-layout-banner" />
            <p className="text-xs text-slate-400">Aplicativos (na ordem em que tocar)</p>
            <Chips list={of("app")} chosen={d.app_ids} onToggle={toggle("app_ids")} testId="lb-layout-app" />
            <input data-testid="lb-layout-message" className={inputCls} placeholder="Mensagem na tela (opcional)" value={d.message || ""} onChange={(e) => setD({ ...d, message: e.target.value })} />
            <div className="flex gap-2 justify-end">
              <Button data-testid="lb-layout-cancel" size="sm" variant="ghost" onClick={() => setD(null)}>Cancelar</Button>
              <Button data-testid="lb-layout-save" size="sm" onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Check className="h-4 w-4 mr-1" /> Salvar layout</Button>
            </div>
          </div>
          <div data-testid="lb-layout-preview" className="aspect-video rounded-xl overflow-hidden border border-white/10 relative bg-gradient-to-br from-slate-900 to-slate-950 p-3 flex flex-col gap-2"
            style={bg?.file_id ? { backgroundImage: `url(${lbImg(company, bg.file_id)})`, backgroundSize: "cover" } : {}}>
            <div className="h-6">{d.logo_file_id && <img src={lbImg(company, d.logo_file_id)} alt="" className="h-6 rounded" />}</div>
            <div className="flex-1 rounded-lg bg-black/30 overflow-hidden">{d.banner_ids[0] && <img src={lbImg(company, items.find((i) => i.id === d.banner_ids[0])?.file_id)} alt="" className="w-full h-full object-cover" />}</div>
            <div className="flex gap-1.5">{d.app_ids.slice(0, 8).map((id) => { const a = items.find((i) => i.id === id); return <div key={id} className="w-9 h-9 rounded-lg bg-white/10 overflow-hidden">{a?.file_id && <img src={lbImg(company, a.file_id)} alt="" className="w-full h-full object-cover" />}</div>; })}</div>
            {d.message && <p className="text-[10px] text-white/80 truncate">{d.message}</p>}
            <span className="absolute top-2 right-2 text-[9px] uppercase tracking-widest text-white/50">prévia da TV</span>
          </div>
        </div>
      )}
      <div className="space-y-2">
        {layouts.map((l) => (
          <div key={l.id} data-testid={`lb-layout-${l.id}`} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0A0D14] p-3">
            <LayoutTemplate className="h-5 w-5 text-emerald-400" />
            <div className="flex-1 min-w-0"><p className="text-sm font-semibold truncate">{l.name}</p><p className="text-[11px] text-slate-500">{l.app_ids.length} apps · {l.banner_ids.length} banners · {l.devices} aparelho(s)</p></div>
            <button data-testid={`lb-layout-edit-${l.id}`} onClick={() => setD({ ...l })} className="p-1.5 text-slate-400 hover:text-slate-200"><Pencil className="h-4 w-4" /></button>
            <button data-testid={`lb-layout-delete-${l.id}`} onClick={() => remove(l)} className="p-1.5 text-slate-400 hover:text-rose-400"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </section>
  );
}
