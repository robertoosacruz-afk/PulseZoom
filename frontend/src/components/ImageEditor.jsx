import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Crop, Download, Pencil, Send, Smile, Trash2, Type, Undo2, X, Minus, Plus } from "lucide-react";
import { useBackClose } from "@/lib/useBackClose";
import { CropStep } from "@/components/editor/CropStep";
import { DrawLayer } from "@/components/editor/DrawLayer";
import { OverlayItem } from "@/components/editor/OverlayItem";
import { EmojiPicker, Swatches, TextEntry } from "@/components/editor/Panels";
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

// WhatsApp-style photo editor before sending: crop/rotate, emojis, text, freehand drawing, download.
export const ImageEditor = ({ file, onCancel, onSend }) => {
  const [base, setBase] = useState(null);
  const [changed, setChanged] = useState(false);
  const [mode, setMode] = useState("view");
  const [strokes, setStrokes] = useState([]);
  const [items, setItems] = useState([]);
  const [sel, setSel] = useState(null);
  const [color, setColor] = useState("#ef4444");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef(null);
  const size = useSize(imgRef, base);
  const close = useBackClose(useCallback(() => onCancel(), [onCancel]));

  useEffect(() => { const u = URL.createObjectURL(file); setBase(u); return () => URL.revokeObjectURL(u); }, [file]);
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const dirty = changed || strokes.length > 0 || items.length > 0;
  const selected = items.find((i) => i.id === sel);

  const render = () => flatten(base, strokes, items);
  const startCrop = async () => {
    if (strokes.length || items.length) { setBase(await toUrl(await render(), "image/png")); setStrokes([]); setItems([]); setChanged(true); }
    setSel(null); setMode("crop");
  };
  const addItem = (it) => { const id = `i${++seq}`; setItems((p) => [...p, { id, x: 0.5, y: 0.5, ...it }]); setSel(id); };
  const patch = (id, p) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const finishText = (text, c) => {
    if (editing?.id) text ? patch(editing.id, { text, color: c }) : setItems((l) => l.filter((i) => i.id !== editing.id));
    else if (text) addItem({ kind: "text", text, color: c, size: 0.07 });
    setEditing(null); setMode("view");
  };
  const exportFile = async () => {
    const c = await render();
    const blob = await new Promise((r) => c.toBlob(r, type, 0.92));
    return new File([blob], file.name.replace(/\.\w+$/, "") + (type === "image/png" ? ".png" : ".jpg"), { type });
  };
  const download = async () => {
    const f = dirty ? await exportFile() : file;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const send = async () => { setBusy(true); const f = dirty ? await exportFile() : file; onSend(f); };

  return createPortal(
    <div data-testid="image-editor" className="fixed inset-0 z-[100] bg-black flex flex-col select-none">
      {mode === "crop" && base ? (
        <CropStep src={base} onCancel={() => setMode("view")} onApply={(u) => { setBase(u); setChanged(true); setMode("view"); }} />
      ) : (<>
        <div className="flex items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <ToolBtn testId="editor-close-btn" label="Cancelar" onClick={close}><X className="h-5 w-5" /></ToolBtn>
          <div className="flex-1" />
          <ToolBtn testId="editor-download-btn" label="Baixar" onClick={download}><Download className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-crop-btn" label="Recortar e girar" onClick={startCrop}><Crop className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-emoji-btn" label="Emoji" active={mode === "emoji"} onClick={() => { setSel(null); setMode("emoji"); }}><Smile className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-text-btn" label="Texto" active={mode === "text"} onClick={() => { setSel(null); setEditing({}); setMode("text"); }}><Type className="h-5 w-5" /></ToolBtn>
          <ToolBtn testId="editor-draw-btn" label="Desenhar" active={mode === "draw"} onClick={() => { setSel(null); setMode(mode === "draw" ? "view" : "draw"); }}><Pencil className="h-5 w-5" /></ToolBtn>
        </div>
        <div className="flex-1 min-h-0 grid place-items-center p-2 overflow-hidden" onPointerDown={() => setSel(null)}>
          {base && (
            <div className="relative inline-block">
              <img ref={imgRef} src={base} alt="Foto" draggable={false} style={{ maxHeight: "calc(100vh - 200px)" }} className="block max-w-full object-contain" />
              <DrawLayer size={size} strokes={strokes} active={mode === "draw"} color={color} width={BRUSH}
                onStroke={(s) => setStrokes((p) => [...p, s])} />
              {items.map((it) => (
                <OverlayItem key={it.id} it={it} size={size} selected={sel === it.id} onSelect={setSel}
                  onMove={(id, x, y) => patch(id, { x, y })} onEdit={(i) => { setEditing(i); setMode("text"); }} />
              ))}
            </div>
          )}
        </div>
        <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 space-y-3">
          {mode === "draw" && (
            <div className="flex items-center justify-center gap-3">
              <Swatches value={color} onChange={setColor} testPrefix="draw" />
              <ToolBtn testId="editor-undo-btn" label="Desfazer" onClick={() => setStrokes((p) => p.slice(0, -1))}><Undo2 className="h-5 w-5" /></ToolBtn>
            </div>
          )}
          {selected && (
            <div data-testid="editor-item-controls" className="flex items-center justify-center gap-2">
              <ToolBtn testId="editor-item-smaller" label="Diminuir" onClick={() => patch(sel, { size: Math.max(0.03, selected.size * 0.8) })}><Minus className="h-5 w-5" /></ToolBtn>
              <ToolBtn testId="editor-item-bigger" label="Aumentar" onClick={() => patch(sel, { size: Math.min(0.6, selected.size * 1.25) })}><Plus className="h-5 w-5" /></ToolBtn>
              <ToolBtn testId="editor-item-delete" label="Remover" onClick={() => { setItems((l) => l.filter((i) => i.id !== sel)); setSel(null); }}><Trash2 className="h-5 w-5 text-rose-400" /></ToolBtn>
            </div>
          )}
          <div className="flex items-center justify-between">
            <p className="text-xs text-white/50">{mode === "draw" ? "Desenhe com o dedo ou o mouse" : "Arraste os emojis e textos; toque no texto selecionado para editar"}</p>
            <button data-testid="editor-send-btn" type="button" disabled={busy || !base} onClick={send} aria-label="Enviar"
              className="h-14 w-14 shrink-0 grid place-items-center rounded-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 shadow-lg transition-colors"><Send className="h-6 w-6" /></button>
          </div>
        </div>
      </>)}
      {mode === "emoji" && <EmojiPicker onClose={() => setMode("view")} onPick={(em) => { addItem({ kind: "emoji", text: em, size: 0.15 }); setMode("view"); }} />}
      {mode === "text" && <TextEntry initial={editing} onCancel={() => { setEditing(null); setMode("view"); }} onDone={finishText} />}
    </div>,
    document.body,
  );
};
