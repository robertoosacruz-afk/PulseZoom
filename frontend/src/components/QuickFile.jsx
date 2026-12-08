import { useRef, useState } from "react";
import { FileText, ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";

export const QuickFileBadge = ({ a, onRemove, testId }) => (
  <span data-testid={testId} className="inline-flex items-center gap-1.5 max-w-full rounded-md border border-white/[0.08] bg-[#0A0D14]/70 px-2 py-1 text-[11px] text-slate-300">
    {a.kind === "image" ? <ImageIcon className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> : <FileText className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
    <span className="truncate">{a.filename}</span>
    {onRemove && <button type="button" onClick={onRemove} data-testid={`${testId}-remove`} title="Tirar arquivo" className="text-slate-500 hover:text-rose-300"><X className="h-3 w-3" /></button>}
  </span>
);

export const QUICK_MAX_FILES = 10;

// Picks the photos or PDFs a quick reply sends together with its text.
export function QuickFileField({ value, onChange }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const upload = async (e) => {
    const picked = Array.from(e.target.files || []); e.target.value = "";
    const room = QUICK_MAX_FILES - value.length;
    if (!picked.length) return;
    if (picked.length > room) toast.error(`Máximo de ${QUICK_MAX_FILES} arquivos por resposta`);
    setBusy(true);
    const added = [];
    for (const f of picked.slice(0, room)) {
      if (f.size > 50 * 1024 * 1024) { toast.error(`${f.name}: maior que 50 MB`); continue; }
      const form = new FormData(); form.append("file", f);
      try { added.push((await api.post("/quick-replies/file", form)).data); }
      catch (err) { toast.error(err.response?.data?.detail || `Não foi possível enviar ${f.name}`); }
    }
    setBusy(false);
    if (added.length) onChange([...value, ...added]);
  };
  return (
    <div className="space-y-2">
      <input ref={ref} type="file" multiple className="hidden" data-testid="qr-file-input" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" onChange={upload} />
      {value.length > 0 && (
        <div data-testid="qr-file-list" className="flex flex-wrap gap-1.5">
          {value.map((a, i) => <QuickFileBadge key={a.file_id} a={a} onRemove={() => onChange(value.filter((_, j) => j !== i))} testId={`qr-file-${i}`} />)}
        </div>
      )}
      {value.length < QUICK_MAX_FILES && (
        <Button data-testid="qr-file-btn" type="button" variant="outline" size="sm" disabled={busy} onClick={() => ref.current?.click()} className="bg-transparent border-white/[0.08] text-xs">
          {busy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5 mr-1.5" />}
          {value.length ? `Adicionar mais (${value.length}/${QUICK_MAX_FILES})` : "Anexar fotos ou PDFs (opcional)"}
        </Button>
      )}
      {value.length > 1 && <p className="text-[11px] text-slate-500">Vão nesta ordem; o texto segue como legenda do primeiro arquivo.</p>}
    </div>
  );
}
