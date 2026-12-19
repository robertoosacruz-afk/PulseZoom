import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BookmarkPlus, X } from "lucide-react";
import { api } from "@/lib/api";

// Saved promotions (text + files): one tap fills the dialog; "Salvar como modelo" keeps the current one.
export function PromoTemplates({ message, files, onUse }) {
  const [list, setList] = useState([]);
  const load = () => api.get("/gestao/promo-templates").then((r) => setList(r.data)).catch(() => {});
  useEffect(() => { load(); }, []);
  const save = async () => {
    const name = window.prompt("Nome do modelo (ex.: Black Friday)")?.trim();
    if (!name) return;
    try { await api.post("/gestao/promo-templates", { name, message, files }); toast.success(`Modelo "${name}" salvo`); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar o modelo"); }
  };
  const remove = async (t) => {
    if (!window.confirm(`Apagar o modelo "${t.name}"?`)) return;
    await api.delete(`/gestao/promo-templates/${t.id}`).then(load).catch(() => toast.error("Não foi possível apagar"));
  };
  return (
    <div data-testid="promo-templates" className="rounded-lg border border-white/[0.07] p-2.5">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold text-slate-300 flex-1">Modelos de promoção</p>
        <button type="button" data-testid="promo-template-save" disabled={!message.trim() && !files.length} onClick={save}
          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40 transition-colors">
          <BookmarkPlus className="h-3.5 w-3.5" /> Salvar como modelo
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {list.map((t, i) => (
          <span key={t.id} className="inline-flex items-center rounded-full border border-sky-500/40 bg-sky-500/10 text-[11px] text-sky-200">
            <button type="button" data-testid={`promo-template-use-${i}`} onClick={() => { onUse(t); toast.success(`Modelo "${t.name}" aplicado`); }}
              className="pl-2.5 pr-1 py-1 hover:text-white">{t.name}{t.files?.length ? ` · ${t.files.length} arquivo(s)` : ""}</button>
            <button type="button" data-testid={`promo-template-delete-${i}`} onClick={() => remove(t)} title="Apagar modelo" className="pr-2 pl-0.5 text-sky-300/70 hover:text-rose-300"><X className="h-3 w-3" /></button>
          </span>
        ))}
        {!list.length && <p data-testid="promo-templates-empty" className="text-[11px] text-slate-500">Nenhum modelo ainda. Escreva a promoção, anexe os arquivos e toque em "Salvar como modelo".</p>}
      </div>
    </div>
  );
}
