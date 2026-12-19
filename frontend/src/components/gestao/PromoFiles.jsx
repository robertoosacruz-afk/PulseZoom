import { useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, Loader2, X, Image as ImageIcon, Video, FileText, Mic } from "lucide-react";
import { api } from "@/lib/api";

const MAX = 5;
const icon = (t = "") => (t.startsWith("image/") ? ImageIcon : t.startsWith("video/") ? Video : t.startsWith("audio/") ? Mic : FileText);

// Promo attachments: photos/banners, videos, PDFs and audios (up to 5, sent in this order).
export function PromoFiles({ files, onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const list = Array.from(e.target.files || []).slice(0, MAX - files.length);
    e.target.value = "";
    if (!list.length) return;
    setBusy(true);
    const added = [];
    for (const f of list) {
      try {
        const form = new FormData();
        form.append("file", f);
        const a = (await api.post("/quick-replies/file", form)).data;
        added.push({ file_id: a.file_id, filename: a.filename || f.name, content_type: a.content_type || f.type });
      } catch (err) { toast.error(`${f.name}: ${err.response?.data?.detail || "não foi possível enviar"}`); }
    }
    onChange([...files, ...added]);
    setBusy(false);
  };
  return (
    <div data-testid="promo-files" className="space-y-2">
      <input ref={input} type="file" multiple accept="image/*,video/*,audio/*,application/pdf" className="hidden" data-testid="promo-files-input" onChange={pick} />
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => {
          const Icon = icon(f.content_type);
          return (
            <span key={f.file_id} data-testid={`promo-file-${i}`} className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 max-w-[220px]">
              <Icon className="h-3.5 w-3.5 text-sky-300 shrink-0" /><span className="truncate">{f.filename}</span>
              <button type="button" data-testid={`promo-file-remove-${i}`} onClick={() => onChange(files.filter((x) => x !== f))} className="text-slate-500 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button>
            </span>
          );
        })}
        {files.length < MAX && (
          <button type="button" data-testid="promo-files-add" disabled={busy} onClick={() => input.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-white/[0.15] px-2.5 py-1 text-xs text-slate-300 hover:border-emerald-500/40 transition-colors">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} Anexar imagem, vídeo, PDF ou áudio
          </button>
        )}
      </div>
      <p className="text-[10px] text-slate-500">Até {MAX} arquivos de até 50 MB. O texto vai junto com a primeira imagem, vídeo ou PDF; com só áudio, o texto vai antes.</p>
    </div>
  );
}
