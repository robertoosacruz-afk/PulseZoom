import { useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, FileCheck2 } from "lucide-react";
import { api, API } from "@/lib/api";

export const uploadProof = (rid, file) => {
  const fd = new FormData();
  fd.append("file", file);
  return api.post(`/gestao/receivables/${rid}/proof`, fd, { headers: { "Content-Type": "multipart/form-data" } });
};

// Paid installment: open the attached payment proof, or attach one.
export function ProofButton({ rec, onDone }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy(true);
    try { await uploadProof(rec.id, f); toast.success("Comprovante anexado"); onDone?.(); }
    catch (err) { toast.error(err.response?.data?.detail || "Não foi possível anexar"); }
    finally { setBusy(false); }
  };
  const cls = "h-8 rounded-md border px-2.5 text-xs inline-flex items-center gap-1 transition-colors";
  if (rec.proof?.file_id) {
    return (
      <a data-testid={`grec-proof-${rec.id}`} href={`${API}/media/${rec.proof.file_id}`} target="_blank" rel="noreferrer" title={rec.proof.filename}
        className={`${cls} border-sky-500/40 text-sky-300 hover:bg-sky-500/10`}><FileCheck2 className="h-3.5 w-3.5" /> Comprovante</a>
    );
  }
  return (
    <>
      <input ref={ref} type="file" accept="image/*,application/pdf" className="hidden" data-testid={`grec-proof-input-${rec.id}`} onChange={pick} />
      <button type="button" data-testid={`grec-proof-attach-${rec.id}`} disabled={busy} onClick={() => ref.current?.click()}
        className={`${cls} border-white/[0.1] text-slate-300 hover:border-sky-500/40 hover:text-sky-300 disabled:opacity-50`}>
        <Paperclip className="h-3.5 w-3.5" /> {busy ? "Enviando…" : "Anexar comprovante"}
      </button>
    </>
  );
}

// Pick a proof before the baixa (sent right after it).
export function ProofPicker({ file, setFile, testId = "gpay-proof" }) {
  const ref = useRef(null);
  return (
    <div className="flex items-center gap-2 text-xs">
      <input ref={ref} type="file" accept="image/*,application/pdf" className="hidden" data-testid={`${testId}-input`} onChange={(e) => setFile(e.target.files?.[0] || null)} />
      <button type="button" data-testid={`${testId}-btn`} onClick={() => ref.current?.click()}
        className="h-8 rounded-md border border-white/[0.1] px-2.5 text-slate-300 hover:border-sky-500/40 hover:text-sky-300 inline-flex items-center gap-1 transition-colors">
        <Paperclip className="h-3.5 w-3.5" /> {file ? "Trocar comprovante" : "Anexar comprovante"}
      </button>
      {file && <span data-testid={`${testId}-name`} className="truncate max-w-[160px] text-slate-400">{file.name}</span>}
      {file && <button type="button" data-testid={`${testId}-clear`} onClick={() => setFile(null)} className="text-slate-500 hover:text-rose-300">remover</button>}
    </div>
  );
}
