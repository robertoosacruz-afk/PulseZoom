import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Loader2, CheckCircle2, AlertTriangle, X } from "lucide-react";
import { toast } from "sonner";

const ACTIVE = ["queued", "running"];

// Shows the background WhatsApp contact import; `kick` changes when a new import starts.
export function WhatsAppImportStatus({ kick, onFinished }) {
  const [job, setJob] = useState(null);
  const [hidden, setHidden] = useState(null);
  const prev = useRef(null);

  useEffect(() => {
    let alive = true;
    let timer;
    const tick = async () => {
      try {
        const j = (await api.get("/contacts/import-whatsapp/latest")).data;
        if (!alive) return;
        if (j && prev.current && ACTIVE.includes(prev.current.status) && prev.current.id === j.id && !ACTIVE.includes(j.status)) {
          if (j.status === "done") { toast.success(`Importação do WhatsApp concluída: ${j.result.created} contatos novos`); onFinished?.(); }
          else toast.error(j.error || "A importação do WhatsApp falhou");
        }
        prev.current = j;
        setJob(j);
        if (j && ACTIVE.includes(j.status)) timer = setTimeout(tick, 2500);
      } catch { if (alive) timer = setTimeout(tick, 5000); }
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
    /* eslint-disable-next-line */
  }, [kick]);

  if (!job || hidden === job.id) return null;
  const running = ACTIVE.includes(job.status);
  if (!running && Date.now() - new Date(job.finished_at || job.created_at).getTime() > 24 * 3600 * 1000) return null;
  const tone = running ? "border-sky-500/30 bg-sky-500/5 text-sky-200"
    : job.status === "done" ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-200" : "border-rose-500/30 bg-rose-500/5 text-rose-200";

  return (
    <div data-testid="wa-import-status" className={`mt-6 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm ${tone}`}>
      {running ? <Loader2 className="h-4 w-4 animate-spin shrink-0" /> : job.status === "done" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
      <p data-testid="wa-import-status-text" className="flex-1 min-w-0">
        {running && "Importando contatos do WhatsApp em segundo plano…"}
        {job.status === "done" && `Importação do WhatsApp concluída: ${job.result.created} novos · ${job.result.existing} já cadastrados${job.result.invalid ? ` · ${job.result.invalid} inválidos` : ""}`}
        {job.status === "failed" && (job.error || "A importação do WhatsApp falhou")}
      </p>
      {!running && (
        <button data-testid="wa-import-status-close" onClick={() => setHidden(job.id)} className="p-1 rounded hover:bg-white/10" title="Fechar">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
