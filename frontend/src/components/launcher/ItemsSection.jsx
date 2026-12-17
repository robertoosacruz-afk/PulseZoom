import { useState } from "react";
import { Plus, Trash2, Pencil, Check } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { ImagePick, lbImg, inputCls } from "@/components/launcher/shared";

const META = {
  app: ["Meus aplicativos", "Nome do app", "Pacote ou link de download (ex.: com.app.tv)"],
  banner: ["Meus banners", "Nome do banner", "Link ao clicar (opcional)"],
  background: ["Meus planos de fundo", "Nome do fundo", ""],
};

// Apps, banners and backgrounds share the same list + inline form.
export function ItemsSection({ kind, items, company, onChanged }) {
  const [draft, setDraft] = useState(null);
  const [title, namePh, linkPh] = META[kind];
  const save = async () => {
    try {
      const body = { kind, name: draft.name, file_id: draft.file_id || null, link: draft.link || "", order: draft.order || 0 };
      draft.id ? await api.put(`/launcher/items/${draft.id}`, body) : await api.post("/launcher/items", body);
      setDraft(null); onChanged();
    } catch (e) { toast.error(e.response?.data?.detail?.[0]?.msg || e.response?.data?.detail || "Preencha o nome"); }
  };
  const remove = async (i) => {
    if (!window.confirm(`Excluir ${i.name}?`)) return;
    await api.delete(`/launcher/items/${i.id}`); onChanged();
  };
  const list = items.filter((i) => i.kind === kind);
  return (
    <section data-testid={`lb-section-${kind}`} className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base md:text-lg font-bold">{title} <span className="text-xs text-slate-500 font-normal">({list.length})</span></h2>
        <Button data-testid={`lb-add-${kind}`} size="sm" onClick={() => setDraft({})} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Plus className="h-4 w-4 mr-1" /> Adicionar</Button>
      </div>
      {draft && (
        <div data-testid={`lb-form-${kind}`} className="flex gap-3 items-start rounded-xl border border-emerald-500/20 p-3">
          <ImagePick company={company} value={draft.file_id} wide={kind !== "app"} testId={`lb-form-${kind}-image`} onChange={(file_id) => setDraft((d) => ({ ...d, file_id }))} />
          <div className="flex-1 space-y-2">
            <input data-testid={`lb-form-${kind}-name`} className={inputCls} placeholder={namePh} value={draft.name || ""} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
            {linkPh && <input data-testid={`lb-form-${kind}-link`} className={inputCls} placeholder={linkPh} value={draft.link || ""} onChange={(e) => setDraft((d) => ({ ...d, link: e.target.value }))} />}
            <div className="flex gap-2 justify-end">
              <Button data-testid={`lb-form-${kind}-cancel`} size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>
              <Button data-testid={`lb-form-${kind}-save`} size="sm" onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Check className="h-4 w-4 mr-1" /> Salvar</Button>
            </div>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {list.map((i) => (
          <div key={i.id} data-testid={`lb-item-${i.id}`} className="group rounded-xl border border-white/[0.06] bg-[#0A0D14] p-2">
            <div className={`${kind === "app" ? "aspect-square" : "aspect-video"} rounded-lg bg-white/5 overflow-hidden`}>{i.file_id && <img src={lbImg(company, i.file_id)} alt="" className="w-full h-full object-cover" />}</div>
            <p className="text-xs font-medium truncate mt-1.5">{i.name}</p>
            {i.link && <p className="text-[10px] text-slate-500 truncate">{i.link}</p>}
            <div className="flex justify-end gap-0.5 mt-1">
              <button data-testid={`lb-item-edit-${i.id}`} onClick={() => setDraft(i)} className="p-1 text-slate-500 hover:text-slate-200"><Pencil className="h-3.5 w-3.5" /></button>
              <button data-testid={`lb-item-delete-${i.id}`} onClick={() => remove(i)} className="p-1 text-slate-500 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        ))}
        {list.length === 0 && !draft && <p className="col-span-full text-xs text-slate-600">Nada cadastrado ainda.</p>}
      </div>
    </section>
  );
}
