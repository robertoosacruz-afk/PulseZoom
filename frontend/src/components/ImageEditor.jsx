import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Crop, Download, Pencil, Send, Smile, Trash2, Type, Undo2, X, Minus, Plus, Shapes } from "lucide-react";
import { useBackClose } from "@/lib/useBackClose";
import { toast } from "sonner";
import { CropStep } from "@/components/editor/CropStep";
import { DrawLayer } from "@/components/editor/DrawLayer";
import { OverlayItem } from "@/components/editor/OverlayItem";
import { EmojiPicker, Swatches, TextEntry } from "@/components/editor/Panels";
import { ShapePicker, SHAPE_GREEN } from "@/components/editor/Shapes";
import { flatten, toUrl } from "@/components/editor/render";

export const CROPPABLE = ["image/jpeg", "image/png", "image/webp"];
const BRUSH = 0.008;
let seq = 0;

const ToolBtn = ({ testId, label, active, onClick, children }) => (
  <button data-testid={testId} type="button" onClick={onClick} aria-label={label} title={label}
    className={`h-11 w-11 shrink-0 grid place-items-center rounded-full transition-colors ${active ? "bg-white text-black" : "bg-black/50 text-white hover:bg-white/20"}`}>{children}</button>
);

const useSize = (ref, dep) => {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, dep]);
  return size;
};

const fresh = (file, caption = "") => ({ id: `p${++seq}`, file, base: URL.createObjectURL(file), strokes: [], items: [], changed: false, caption });
const dirty = (p) => p.changed || p.strokes.length > 0 || p.items.length > 0;

async function exportPhoto(p) {
  if (!dirty(p)) return p.file;
  const type = p.file.type === "image/png" ? "image/png" : "image/jpeg";
  const c = await flatten(p.base, p.strokes, p.items);
  const blob = await new Promise((r) => c.toBlob(r, type, 0.92));
  return new File([blob], p.file.name.replace(/\.\w+$/, "") + (type === "image/png" ? ".png" : ".jpg"), { type });
}

const Thumbs = ({ photos, cur, onPick, onRemove }) => (
  <div data-testid="editor-thumbs" className="flex gap-2 overflow-x-auto pb-1">
    {photos.map((p, i) => (
      <div key={p.id} className="relative shrink-0">
        <button type="button" data-testid={`editor-thumb-${i}`} onClick={() => onPick(i)}
          className={`h-14 w-14 rounded-lg overflow-hidden border-2 ${i === cur ? "border-emerald-400" : "border-transparent opacity-70"}`}>
          <img src={p.base} alt="" className="h-full w-full object-cover" />
        </button>
        {photos.length > 1 && i === cur && (
          <button type="button" data-testid={`editor-thumb-remove-${i}`} onClick={() => onRemove(i)} aria-label="Tirar foto"
            className="absolute -top-1.5 -right-1.5 h-5 w-5 grid place-items-center rounded-full bg-rose-500 text-white"><X className="h-3 w-3" /></button>
        )}
      </div>
    ))}
  </div>
);

// WhatsApp-style photo editor: one or more photos, crop/rotate, emojis, text, drawing, caption, download.
export const ImageEditor = ({ files, initialCaption = "", withCaption = true, onCancel, onSend }) => {
  const [photos, setPhotos] = useState(() => files.map((f, i) => fresh(f, i === 0 ? initialCaption : "")));
  const [cur, setCur] = useState(0);
  const [mode, setMode] = useState("view");
  const [sel, setSel] = useState(null);
  const [color, setColor] = useState("#ef4444");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef(null);
  const p = photos[cur];
  const size = useSize(imgRef, p.base);
  const close = useBackClose(useCallback(() => onCancel(), [onCancel]));

  const upd = (patch) => setPhotos((list) => list.map((x, i) => (i === cur ? { ...x, ...(typeof patch === "function" ? patch(x) : patch) } : x)));
  const selected = p.items.find((i) => i.id === sel);
  const patchItem = (id, v) => upd((x) => ({ items: x.items.map((i) => (i.id === id ? { ...i, ...v } : i)) }));
  const addItem = (it) => { const id = `i${++seq}`; upd((x) => ({ items: [...x.items, { id, x: 0.5, y: 0.5, ...it }] })); setSel(id); };
  const pick = (i) => { setSel(null); setMode("view"); setCur(i); };
  const remove = (i) => { setPhotos((l) => l.filter((_, k) => k !== i)); setCur(Math.max(0, i - 1)); setSel(null); };

  const startCrop = async () => {
    if (p.strokes.length || p.items.length) upd({ base: await toUrl(await flatten(p.base, p.strokes, p.items), "image/png"), strokes: [], items: [], changed: true });
    setSel(null); setMode("crop");
  };
  const finishText = (text, c) => {
    if (editing?.id) text ? patchItem(editing.id, { text, color: c }) : upd((x) => ({ items: x.items.filter((i) => i.id !== editing.id) }));
    else if (text) addItem({ kind: "text", text, color: c, size: 0.07 });
    setEditing(null); setMode("view");
  };
  const download = async () => {
    const f = await exportPhoto(p);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const send = async () => {
    setBusy(true);
    try {
      const out = [];
      for (const x of photos) out.push({ file: await exportPhoto(x), caption: x.caption.trim() });
      onSend(out);
    } catch {
      toast.error("Não foi possível preparar a foto. Tente de novo.");
      setBusy(false);
    }
  };

  return createPortal(
    <div data-testid="image-editor" className="fixed inset-0 z-[100] bg-black flex flex-col select-none">
      {mode === "crop" ? (
        <CropStep src={p.base} onCancel={() => setMode("view")} onApply={(u) => { upd({ base: u, changed: true }); setMode("view"); }} />
      ) : (<>
        <div className="flex items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <ToolBtn testId="editor-close-btn" label="Cancelar" onClick={close}><X className="h-5 w-5" /></ToolBtn>
          <div className="flex-1" />
          <ToolBtn testId="editor-download-btn" label="Baixar" onClick={download}><Download className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-crop-btn" label="Recortar e girar" onClick={startCrop}><Crop className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-emoji-btn" label="Emoji" active={mode === "emoji"} onClick={() => { setSel(null); setMode("emoji"); }}><Smile className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-shape-btn" label="Formas" active={mode === "shape"} onClick={() => { setSel(null); setMode("shape"); }}><Shapes className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-text-btn" label="Texto" active={mode === "text"} onClick={() => { setSel(null); setEditing({}); setMode("text"); }}><Type className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-draw-btn" label="Desenhar" active={mode === "draw"} onClick={() => { setSel(null); setMode(mode === "draw" ? "view" : "draw"); }}><Pencil className="h-5 w-5" /></ToolBtn>
        </div>
        <div className="flex-1 min-h-0 grid place-items-center p-2 overflow-hidden" onPointerDown={() => setSel(null)}>
          <div className="relative inline-block">
            <img ref={imgRef} src={p.base} alt="Foto" draggable={false} style={{ maxHeight: `calc(100vh - ${photos.length > 1 ? 300 : 240}px)` }} className="block max-w-full object-contain" />
            <DrawLayer size={size} strokes={p.strokes} active={mode === "draw"} color={color} width={BRUSH}
              onStroke={(s) => upd((x) => ({ strokes: [...x.strokes, s] }))} />
            {p.items.map((it) => (
              <OverlayItem key={it.id} it={it} size={size} selected={sel === it.id} onSelect={setSel}
                onMove={(id, x, y) => patchItem(id, { x, y })} onEdit={(i) => { setEditing(i); setMode("text"); }} />
            ))}
          </div>
        </div>
        <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 space-y-2.5">
          {mode === "draw" && (
            <div className="flex items-center justify-center gap-3">
              <Swatches value={color} onChange={setColor} testPrefix="draw" />
              <ToolBtn testId="editor-undo-btn" label="Desfazer" onClick={() => upd((x) => ({ strokes: x.strokes.slice(0, -1) }))}><Undo2 className="h-5 w-5" /></ToolBtn>
            </div>
          )}
          {selected && (
            <>
            {selected.kind === "shape" && <Swatches value={selected.color} onChange={(c) => patchItem(sel, { color: c })} testPrefix="shape" />}
            <div data-testid="editor-item-controls" className="flex items-center justify-center gap-2">
              <ToolBtn testId="editor-item-smaller" label="Diminuir" onClick={() => patchItem(sel, { size: Math.max(0.03, selected.size * 0.8) })}><Minus className="h-5 w-5" /></ToolBtn>
              <ToolBtn testId="editor-item-bigger" label="Aumentar" onClick={() => patchItem(sel, { size: Math.min(0.6, selected.size * 1.25) })}><Plus className="h-5 w-5" /></ToolBtn>
              <ToolBtn testId="editor-item-delete" label="Remover" onClick={() => { upd((x) => ({ items: x.items.filter((i) => i.id !== sel) })); setSel(null); }}><Trash2 className="h-5 w-5 text-rose-400" /></ToolBtn>
            </div>
            </>
          )}
          {photos.length > 1 && <Thumbs photos={photos} cur={cur} onPick={pick} onRemove={remove} />}
          <div className="flex items-end gap-2">
            {withCaption ? (
              <textarea data-testid="editor-caption-input" value={p.caption} onChange={(e) => upd({ caption: e.target.value })} rows={1} maxLength={1000}
                placeholder={photos.length > 1 ? `Legenda da foto ${cur + 1}…` : "Adicione uma legenda…"}
                className="flex-1 min-h-[48px] max-h-28 resize-none rounded-3xl bg-white/10 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/50 outline-none focus:border-emerald-400/60" />
            ) : <div className="flex-1" />}
            <button data-testid="editor-send-btn" type="button" disabled={busy} onClick={send} aria-label="Enviar"
              className="relative h-12 w-12 shrink-0 grid place-items-center rounded-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 shadow-lg transition-colors">
              <Send className="h-5 w-5" />
              {photos.length > 1 && <span className="absolute -top-1 -right-1 h-5 min-w-5 px-1 rounded-full bg-white text-black text-[11px] font-bold grid place-items-center">{photos.length}</span>}
            </button>
          </div>
        </div>
      </>)}
      {mode === "shape" && <ShapePicker onClose={() => setMode("view")} onPick={(shape) => { addItem({ kind: "shape", shape, color: SHAPE_GREEN, size: 0.3 }); setMode("view"); }} />}
      {mode === "emoji" && <EmojiPicker onClose={() => setMode("view")} onPick={(em) => { addItem({ kind: "emoji", text: em, size: 0.15 }); setMode("view"); }} />}
      {mode === "text" && <TextEntry initial={editing} onCancel={() => { setEditing(null); setMode("view"); }} onDone={finishText} />}
    </div>,
    document.body,
  );
};
