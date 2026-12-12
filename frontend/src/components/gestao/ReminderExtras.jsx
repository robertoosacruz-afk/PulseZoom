import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2, Video, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

export const TAGS = [
  ["nome", "Nome"], ["valor", "Valor"], ["vencimento", "Vencimento"], ["dia", "Dia"], ["plano", "Plano"],
  ["pix", "Pix"], ["parcelas", "Parcelas"], ["empresa", "Empresa"],
];

// Clickable tags that insert {tag} where the cursor is in the message.
export function TagChips({ id, textareaRef, value, onChange }) {
  const insert = (tag) => {
    const el = textareaRef.current;
    const at = el ? el.selectionStart : value.length;
    const next = `${value.slice(0, at)}{${tag}}${value.slice(el ? el.selectionEnd : at)}`;
    onChange(next);
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = at + tag.length + 2; } });
  };
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {TAGS.map(([tag, label]) => (
        <button key={tag} type="button" data-testid={`greminder-${id}-tag-${tag}`} onClick={() => insert(tag)}
          className="rounded-full border border-emerald-500/30 bg-emerald-500/[0.08] px-2.5 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20 transition-colors">
          {label}
        </button>
      ))}
    </div>
  );
}

// Photo or video sent with this reminder (the message becomes its caption).
export function ReminderMedia({ id, media, onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : null;
    if (!kind) return toast.error("Escolha uma foto ou um vídeo");
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const att = (await api.post("/quick-replies/file", form)).data;
      onChange({ file_id: att.file_id, kind, filename: att.filename || file.name, content_type: att.content_type || file.type, size: att.size ?? file.size });
    } catch (err) {
      toast.error(err.response?.data?.detail || "Não foi possível enviar o arquivo");
    } finally { setBusy(false); }
  };
  const Icon = media?.kind === "video" ? Video : ImageIcon;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input ref={input} type="file" accept="image/*,video/*" className="hidden" data-testid={`greminder-${id}-media-input`} onChange={pick} />
      {media ? (
        <>
          <span data-testid={`greminder-${id}-media`} className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300">
            <Icon className="h-3.5 w-3.5 text-sky-300" /> {media.filename}
          </span>
          <button type="button" data-testid={`greminder-${id}-media-remove`} onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"><Trash2 className="h-3.5 w-3.5" /> Apagar mídia</button>
        </>
      ) : (
        <button type="button" data-testid={`greminder-${id}-media-add`} disabled={busy} onClick={() => input.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-white/[0.15] px-2.5 py-1 text-xs text-slate-300 hover:border-emerald-500/40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Adicionar foto ou vídeo
        </button>
      )}
    </div>
  );
}
