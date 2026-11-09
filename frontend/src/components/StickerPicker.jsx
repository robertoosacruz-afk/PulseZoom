import { useEffect, useRef, useState } from "react";
import { api, API } from "@/lib/api";
import { prepareUpload } from "@/lib/chunkedUpload";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Loader2, Plus, Smile, Trash2 } from "lucide-react";
import { toast } from "sonner";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.zip,application/zip";

const addFiles = async (files) => {
  let added = 0, skipped = 0;
  for (const f of files) {
    try {
      const fields = await prepareUpload(f);
      const form = new FormData();
      if (fields.file) form.append("files", fields.file);
      else form.append("upload_id", fields.upload_id);
      const r = await api.post("/stickers", form);
      added += r.data.added.length; skipped += r.data.skipped;
    } catch { skipped += 1; }
  }
  return { added, skipped };
};

// Team sticker library: pick one to send, or add images / ZIP packs.
export const StickerPicker = ({ disabled, onPick, className = "" }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const load = () => api.get("/stickers").then((r) => setItems(r.data)).catch(() => {});
  useEffect(() => { if (open) load(); }, [open]);

  const upload = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setBusy(true);
    try {
      const { added, skipped } = await addFiles(files);
      if (!added) return toast.error("Nenhuma figurinha adicionada — use PNG, JPG, WEBP, GIF ou um ZIP com elas");
      toast.success(`${added} figurinha(s) adicionada(s)${skipped ? ` · ${skipped} ignorada(s)` : ""}`);
      load();
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível adicionar as figurinhas"); }
    finally { setBusy(false); }
  };
  const remove = async (s) => {
    if (!window.confirm("Remover esta figurinha da biblioteca?")) return;
    await api.delete(`/stickers/${s.id}`).then(load).catch(() => toast.error("Não foi possível remover"));
  };
  const pick = (s) => { setOpen(false); onPick(s); };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button data-testid="sticker-btn" type="button" variant="ghost" size="icon" disabled={disabled} title="Enviar figurinha"
          className={`h-11 w-11 shrink-0 text-slate-300 hover:text-amber-300 hover:bg-amber-500/10 ${className}`}>
          <Smile className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" collisionPadding={8} data-testid="sticker-picker" className="w-80 p-3 bg-[#0E121B] border-white/[0.08] text-slate-100">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold">Figurinhas</p>
          <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" data-testid="sticker-upload-input" onChange={upload} />
          <Button data-testid="sticker-add-btn" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}
            className="h-7 bg-transparent border-white/[0.08] text-xs">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5 mr-1" />} Adicionar
          </Button>
        </div>
        <div className="grid grid-cols-4 gap-1.5 max-h-72 overflow-y-auto">
          {items.map((s) => (
            <div key={s.id} className="relative group">
              <button data-testid={`sticker-item-${s.id}`} type="button" onClick={() => pick(s)} title={s.name}
                className="aspect-square w-full rounded-lg hover:bg-white/[0.06] p-1 transition-colors">
                <img src={`${API}/media/${s.file_id}`} alt={s.name} loading="lazy" className="w-full h-full object-contain" />
              </button>
              <button data-testid={`sticker-delete-${s.id}`} type="button" onClick={() => remove(s)}
                className="absolute -top-1 -right-1 grid sm:hidden sm:group-hover:grid place-items-center h-5 w-5 rounded-full bg-rose-500 text-white">
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        {items.length === 0 && <p data-testid="sticker-empty" className="text-xs text-slate-500 py-4 text-center">Nenhuma figurinha ainda. Adicione imagens (PNG, JPG, WEBP, GIF) ou um ZIP com o pacote.</p>}
      </PopoverContent>
    </Popover>
  );
};
