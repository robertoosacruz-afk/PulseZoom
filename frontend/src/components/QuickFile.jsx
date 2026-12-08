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

// Picks the photo or PDF a quick reply sends together with its text.
export function QuickFileField({ value, onChange }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const upload = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) return toast.error("Arquivo maior que 50 MB");
    setBusy(true);
    const form = new FormData(); form.append("file", f);
    try { onChange((await api.post("/quick-replies/file", form)).data); }
    catch (err) { toast.error(err.response?.data?.detail || "Não foi possível enviar o arquivo"); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <input ref={ref} type="file" className="hidden" data-testid="qr-file-input" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" onChange={upload} />
      {value ? <QuickFileBadge a={value} onRemove={() => onChange(null)} testId="qr-file" /> : (
        <Button data-testid="qr-file-btn" type="button" variant="outline" size="sm" disabled={busy} onClick={() => ref.current?.click()} className="bg-transparent border-white/[0.08] text-xs">
          {busy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5 mr-1.5" />} Anexar foto ou PDF (opcional)
        </Button>
      )}
    </div>
  );
}
