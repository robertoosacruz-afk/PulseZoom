import { useEffect, useRef, useState } from "react";
import { api, API } from "@/lib/api";
import { prepareUpload } from "@/lib/chunkedUpload";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, FolderInput, Loader2, Plus, Smile, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,.zip,application/zip";
const TOP = "__top";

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

const Tab = ({ id, active, onClick, children }) => (
  <button data-testid={`sticker-tab-${id}`} type="button" onClick={onClick}
    className={`shrink-0 px-2.5 py-1 rounded-full text-xs transition-colors inline-flex items-center gap-1 ${active ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30" : "text-slate-400 border border-white/[0.06] hover:text-slate-200"}`}>
    {children}
  </button>
);

const StickerCell = ({ s, organizing, selected, onClick, onDelete }) => (
  <div className="relative group">
    <button data-testid={`sticker-item-${s.id}`} type="button" onClick={onClick} title={s.name}
      className={`aspect-square w-full rounded-lg p-1 transition-colors ${selected ? "bg-emerald-500/20 ring-1 ring-emerald-400" : "hover:bg-white/[0.06]"}`}>
      <img src={`${API}/media/${s.file_id}`} alt={s.name} loading="lazy" className="w-full h-full object-contain" />
    </button>
    {selected && <span className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-emerald-500 grid place-items-center"><Check className="h-3 w-3 text-emerald-950" /></span>}
    {organizing && (
      <button data-testid={`sticker-delete-${s.id}`} type="button" onClick={onDelete}
        className="absolute -top-1 -right-1 grid place-items-center h-5 w-5 rounded-full bg-rose-500 text-white"><Trash2 className="h-3 w-3" /></button>
    )}
  </div>
);

const MoveBar = ({ count, packs, onMove }) => {
  const [pack, setPack] = useState("");
  return (
    <div data-testid="sticker-move-bar" className="mt-2 flex items-center gap-1.5">
      <Input data-testid="sticker-move-input" list="sticker-packs" value={pack} onChange={(e) => setPack(e.target.value)} maxLength={40}
        placeholder={`Mover ${count} para a pasta…`} className="h-8 text-xs bg-[#111622] border-white/[0.08]" />
      <datalist id="sticker-packs">{packs.map((p) => <option key={p} value={p} />)}</datalist>
      <Button data-testid="sticker-move-btn" size="sm" disabled={!count || !pack.trim()} onClick={() => onMove(pack.trim())}
        className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><FolderInput className="h-3.5 w-3.5" /></Button>
    </div>
  );
};

// Team sticker library: most used first, folders, organise mode to move/delete, add images or ZIP packs.
export const StickerPicker = ({ disabled, onPick, className = "" }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [tab, setTab] = useState(null);
  const [busy, setBusy] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [sel, setSel] = useState({});
  const inputRef = useRef(null);
  const load = () => api.get("/stickers").then((r) => setItems(r.data)).catch(() => {});
  useEffect(() => { if (open) load(); else { setOrganizing(false); setSel({}); setTab(null); } }, [open]);

  const packs = [...new Set(items.map((s) => s.pack))].sort((a, b) => (a === "Geral" ? -1 : b === "Geral" ? 1 : a.localeCompare(b)));
  const top = items.filter((s) => s.use_count > 0).sort((a, b) => b.use_count - a.use_count).slice(0, 16);
  const current = tab && (tab === TOP ? top.length : packs.includes(tab)) ? tab : (top.length ? TOP : packs[0]);
  const shown = current === TOP ? top : items.filter((s) => s.pack === current);
  const selected = Object.keys(sel).filter((k) => sel[k]);

  const upload = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setBusy(true);
    try {
      const { added, skipped } = await addFiles(files);
      if (!added) return toast.error("Nenhuma figurinha adicionada — use PNG, JPG, WEBP, GIF ou um ZIP com elas");
      toast.success(`${added} figurinha(s) adicionada(s) em "Geral"${skipped ? ` · ${skipped} ignorada(s)` : ""}`);
      setTab("Geral");
      load();
    } finally { setBusy(false); }
  };
  const remove = async (s) => {
    if (!window.confirm("Remover esta figurinha da biblioteca?")) return;
    await api.delete(`/stickers/${s.id}`).then(load).catch(() => toast.error("Não foi possível remover"));
  };
  const move = async (pack) => {
    try {
      await api.post("/stickers/move", { ids: selected, pack });
      toast.success(`${selected.length} figurinha(s) movida(s) para "${pack}"`);
      setSel({}); setTab(pack); load();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível mover"); }
  };
  const click = (s) => {
    if (organizing) return setSel((p) => ({ ...p, [s.id]: !p[s.id] }));
    setOpen(false); onPick(s);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button data-testid="sticker-btn" type="button" variant="ghost" size="icon" disabled={disabled} title="Enviar figurinha"
          className={`h-11 w-11 shrink-0 text-slate-300 hover:text-amber-300 hover:bg-amber-500/10 ${className}`}>
          <Smile className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" collisionPadding={8} data-testid="sticker-picker" className="w-80 p-3 bg-[#0E121B] border-white/[0.08] text-slate-100">
        <div className="flex items-center justify-between gap-1.5 mb-2">
          <p className="text-sm font-semibold flex-1">Figurinhas</p>
          {items.length > 0 && (
            <Button data-testid="sticker-organize-btn" size="sm" variant="ghost" onClick={() => { setOrganizing((o) => !o); setSel({}); }}
              className={`h-7 text-xs ${organizing ? "text-emerald-300" : "text-slate-400"}`}>{organizing ? "Concluir" : "Organizar"}</Button>
          )}
          <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" data-testid="sticker-upload-input" onChange={upload} />
          <Button data-testid="sticker-add-btn" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}
            className="h-7 bg-transparent border-white/[0.08] text-xs">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5 mr-1" />} Adicionar
          </Button>
        </div>
        {items.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
            {top.length > 0 && <Tab id="top" active={current === TOP} onClick={() => setTab(TOP)}><Star className="h-3 w-3" /> Mais usadas</Tab>}
            {packs.map((p) => <Tab key={p} id={p} active={current === p} onClick={() => setTab(p)}>{p}</Tab>)}
          </div>
        )}
        <div className="grid grid-cols-4 gap-1.5 max-h-64 overflow-y-auto">
          {shown.map((s) => <StickerCell key={s.id} s={s} organizing={organizing} selected={!!sel[s.id]} onClick={() => click(s)} onDelete={() => remove(s)} />)}
        </div>
        {items.length === 0 && <p data-testid="sticker-empty" className="text-xs text-slate-500 py-4 text-center">Nenhuma figurinha ainda. Adicione imagens (PNG, JPG, WEBP, GIF) ou um ZIP com o pacote.</p>}
        {organizing && <MoveBar count={selected.length} packs={packs} onMove={move} />}
      </PopoverContent>
    </Popover>
  );
};
