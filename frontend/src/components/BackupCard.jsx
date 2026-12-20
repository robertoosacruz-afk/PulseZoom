import { useEffect, useRef, useState } from "react";
import { api, API, getAuthToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { DatabaseBackup, Download, Upload, RotateCcw, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import dayjs from "dayjs";

const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const addedMsg = (a) => `${a.gestao_clients ?? 0} clientes, ${a.conversations} conversas, ${a.messages} mensagens, ${a.photos ?? 0} fotos e ${a.pdfs ?? 0} PDFs recuperados (o que já existia foi mantido)`;

async function downloadBackup(b) {
  const token = await getAuthToken();
  const res = await fetch(`${API}/admin/backups/${b.id}/download`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return toast.error("Não foi possível baixar o backup");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = `pulsezoom-backup-${dayjs(b.created_at).format("YYYY-MM-DD-HHmm")}.jsonl.gz`; a.click();
  URL.revokeObjectURL(url);
}

function BackupRow({ b, busy, onRestore }) {
  return (
    <div data-testid={`backup-row-${b.id}`} className="flex items-center gap-3 py-2.5 border-b border-white/[0.06] last:border-0 text-sm">
      {b.status === "running" ? <Loader2 className="h-4 w-4 animate-spin text-sky-400 shrink-0" />
        : b.status === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" /> : <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />}
      <div className="flex-1 min-w-0">
        <p className="truncate">{dayjs(b.created_at).format("DD/MM/YYYY HH:mm")} · {b.kind === "auto" ? "automático" : "manual"}</p>
        <p className="text-[11px] text-slate-500 truncate">
          {b.status === "running" && "Gerando…"}
          {b.status === "done" && `${b.counts.gestao_clients ?? 0} clientes · ${b.counts.conversations} conversas · ${b.counts.messages} mensagens · ${b.counts.photos ?? 0} fotos · ${b.counts.pdfs ?? 0} PDFs · ${fmtSize(b.size)}`}
          {b.status === "failed" && (b.error || "Falhou")}
        </p>
      </div>
      {b.status === "done" && (<>
        <Button data-testid={`backup-download-${b.id}`} size="icon" variant="ghost" title="Baixar" onClick={() => downloadBackup(b)} className="h-8 w-8 text-slate-300"><Download className="h-4 w-4" /></Button>
        <Button data-testid={`backup-restore-${b.id}`} size="icon" variant="ghost" title="Restaurar este backup" disabled={busy} onClick={() => onRestore(b)} className="h-8 w-8 text-slate-300"><RotateCcw className="h-4 w-4" /></Button>
      </>)}
    </div>
  );
}

export function BackupCard() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const load = async () => setItems((await api.get("/admin/backups")).data);
  useEffect(() => { load().catch(() => {}); }, []);
  useEffect(() => {
    if (!items.some((b) => b.status === "running")) return;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [items]);

  const create = async () => {
    try { await api.post("/admin/backups"); toast.success("Backup iniciado"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível iniciar o backup"); }
  };
  const restoreWith = async (request) => {
    setBusy(true);
    try { const r = await request(); toast.success(addedMsg(r.data.added)); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível restaurar"); }
    finally { setBusy(false); }
  };
  const onRestore = (b) => window.confirm("Restaurar este backup? Só os clientes, conversas, mensagens, fotos e PDFs que estiverem faltando serão adicionados; nada atual é apagado.")
    && restoreWith(() => api.post(`/admin/backups/${b.id}/restore`));
  const onFile = (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    const form = new FormData(); form.append("file", f);
    restoreWith(() => api.post("/admin/backups/restore-upload", form));
  };

  return (
    <section data-testid="settings-backup" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-500/10 grid place-items-center shrink-0"><DatabaseBackup className="h-4 w-4 text-emerald-400" /></div>
          <div>
            <h2 className="text-base font-semibold">Backup diário</h2>
            <p className="text-xs text-slate-400 mt-0.5">Cópia automática todo dia às 3h (últimos 30 dias) com todos os clientes, conversas, fotos e PDFs. Restaurar só adiciona o que estiver faltando.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <input ref={fileRef} type="file" accept=".gz,.jsonl,application/gzip" className="hidden" data-testid="backup-upload-input" onChange={onFile} />
          <Button data-testid="backup-upload-btn" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()} className="bg-transparent border-white/[0.12]">
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />} Subir backup
          </Button>
          <Button data-testid="backup-create-btn" onClick={create} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            <DatabaseBackup className="h-4 w-4 mr-2" /> Fazer backup agora
          </Button>
        </div>
      </div>
      <div data-testid="backup-list" className="mt-4">
        {items.length === 0 ? <p className="text-xs text-slate-500">Nenhum backup ainda.</p>
          : items.map((b) => <BackupRow key={b.id} b={b} busy={busy} onRestore={onRestore} />)}
      </div>
    </section>
  );
}
