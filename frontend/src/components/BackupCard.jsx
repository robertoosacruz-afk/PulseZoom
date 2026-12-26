import { useEffect, useRef, useState } from "react";
import { api, API, getAuthToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DatabaseBackup, Download, Upload, RotateCcw, Loader2, CheckCircle2, AlertTriangle, Cloud } from "lucide-react";
import { toast } from "sonner";
import dayjs from "dayjs";
import { DriveStoreCard } from "@/components/DriveStoreCard";

const fmtSize = (b) => (b > 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const n = (v) => v ?? 0;
const addedMsg = (a) => `${n(a.gestao_clients)} clientes, ${a.conversations} conversas, ${a.messages} mensagens, ${n(a.photos)} fotos, ${n(a.pdfs)} PDFs, ${n(a.apks)} APKs, ${n(a.videos)} vídeos e ${n(a.audios)} áudios recuperados (o que já existia foi mantido)`;
const countsText = (c) => [`${n(c.gestao_clients)} clientes`, `${c.conversations} conversas`, `${c.messages} mensagens`, `${n(c.photos)} fotos`, `${n(c.pdfs)} PDFs`, `${n(c.apks)} APKs`,
  ...(c.videos || c.audios ? [`${n(c.videos)} vídeos`, `${n(c.audios)} áudios`] : [])].join(" · ");
const MAX = 50 * 1024 ** 3;

async function downloadBackup(b) {
  const token = await getAuthToken();
  const res = await fetch(`${API}/admin/backups/${b.id}/download`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return toast.error("Não foi possível baixar o backup");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = `pulsezoom-backup-${dayjs(b.created_at).format("YYYY-MM-DD-HHmm")}.jsonl.gz`; a.click();
  URL.revokeObjectURL(url);
}

// Backup files up to 50 GB go up in 1 MB pieces (each piece retried), then the restore runs on the server.
async function uploadBackup(file, onProgress) {
  const { data } = await api.post("/uploads", { filename: file.name, content_type: "application/gzip", size: file.size, purpose: "backup" });
  const total = Math.ceil(file.size / data.chunk_size);
  for (let i = 0; i < total; i++) {
    const part = file.slice(i * data.chunk_size, Math.min(file.size, (i + 1) * data.chunk_size));
    for (let attempt = 0; ; attempt++) {
      try { await api.put(`/uploads/${data.upload_id}/chunks/${i}`, part, { headers: { "Content-Type": "application/octet-stream" } }); break; }
      catch (e) { if (attempt >= 4 || (e.response && e.response.status < 500)) throw e; await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); }
    }
    onProgress(Math.round(((i + 1) / total) * 100));
  }
  const form = new FormData(); form.append("upload_id", data.upload_id);
  return api.post("/admin/backups/restore-upload", form);
}

function BackupRow({ b, busy, onRestore }) {
  const d = b.drive;
  return (
    <div data-testid={`backup-row-${b.id}`} className="flex items-center gap-3 py-2.5 border-b border-white/[0.06] last:border-0 text-sm">
      {b.status === "running" ? <Loader2 className="h-4 w-4 animate-spin text-sky-400 shrink-0" />
        : b.status === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" /> : <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />}
      <div className="flex-1 min-w-0">
        <p className="truncate">{dayjs(b.created_at).format("DD/MM/YYYY HH:mm")} · {b.kind === "auto" ? "automático" : "manual"}
          {d && <span data-testid={`backup-drive-${b.id}`} title={d.error || "Cópia no Google Drive"} className={`ml-2 inline-flex items-center gap-1 text-[11px] ${d.status === "done" ? "text-sky-300" : "text-rose-300"}`}><Cloud className="h-3 w-3" />{d.status === "done" ? "Drive" : "Drive falhou"}</span>}
        </p>
        <p className="text-[11px] text-slate-500 truncate" title={b.status === "done" ? countsText(b.counts) : ""}>
          {b.status === "running" && "Gerando…"}
          {b.status === "done" && `${countsText(b.counts)} · ${fmtSize(b.size)}`}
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

function BackupOptions() {
  const [s, setS] = useState(null);
  useEffect(() => { api.get("/admin/backups/settings").then((r) => setS(r.data)).catch(() => {}); }, []);
  if (!s) return null;
  const save = async (patch, msg) => {
    const next = { ...s, ...patch };
    setS(next);
    try { setS((await api.put("/admin/backups/settings", { include_av: next.include_av, drive: next.drive, alert_phone: next.alert_phone })).data); if (msg) toast.success(msg); }
    catch { toast.error("Não foi possível salvar"); }
  };
  const row = "flex items-center justify-between gap-3 text-xs text-slate-300";
  return (
    <div data-testid="backup-options" className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 space-y-3">
      <label className={row}>Incluir vídeos e áudios (o arquivo fica bem maior)
        <Switch className="data-[state=unchecked]:bg-slate-600" data-testid="backup-include-av" checked={s.include_av} onCheckedChange={(v) => save({ include_av: v }, v ? "Vídeos e áudios entram no próximo backup" : "Vídeos e áudios fora do backup")} /></label>
      {s.drive_available && (
        <label className={row}><span className="flex items-center gap-1.5"><Cloud className="h-3.5 w-3.5 text-sky-300" /> Enviar uma cópia para o Google Drive (pasta "Pulse Zoom - Backups")</span>
          <Switch className="data-[state=unchecked]:bg-slate-600" data-testid="backup-drive-toggle" checked={s.drive} onCheckedChange={(v) => save({ drive: v }, v ? "Cópia no Google Drive ligada" : "Cópia no Google Drive desligada")} /></label>
      )}
      <DriveStoreCard />
      <div className="space-y-1">
        <p className="text-xs text-slate-300">Aviso no WhatsApp quando o backup diário terminar ou falhar</p>
        <div className="flex gap-2 max-w-md">
          <Input data-testid="backup-alert-phone" value={s.alert_phone} onChange={(e) => setS({ ...s, alert_phone: e.target.value })} placeholder="Seu WhatsApp (ex.: 11 98888-7777) — vazio desliga" className="h-9 bg-[#1A2130] border-white/[0.08] text-xs" />
          <Button data-testid="backup-alert-save" size="sm" onClick={() => save({}, s.alert_phone ? "Aviso do backup ativado" : "Aviso do backup desligado")} className="h-9 bg-white/10 hover:bg-white/15 text-slate-100">Salvar</Button>
        </div>
      </div>
    </div>
  );
}

export function BackupCard() {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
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
  const follow = async (rid) => {
    for (;;) {
      await new Promise((r) => setTimeout(r, 3000));
      const { data } = await api.get(`/admin/backups/restores/${rid}`);
      if (data.status === "done") return toast.success(addedMsg(data.added), { duration: 10000 });
      if (data.status === "failed") return toast.error(data.error || "Não foi possível restaurar");
    }
  };
  const restoreWith = async (request) => {
    setBusy(true);
    try { const r = await request(); setProgress("restoring"); await follow(r.data.restore_id); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível restaurar"); }
    finally { setBusy(false); setProgress(null); }
  };
  const onRestore = (b) => window.confirm("Restaurar este backup? Só os clientes, conversas, mensagens e arquivos que estiverem faltando serão adicionados; nada atual é apagado.")
    && restoreWith(() => api.post(`/admin/backups/${b.id}/restore`));
  const onFile = (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (f.size > MAX) return toast.error("Arquivo maior que 50 GB");
    setProgress(0);
    restoreWith(() => uploadBackup(f, setProgress));
  };

  return (
    <section data-testid="settings-backup" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-500/10 grid place-items-center shrink-0"><DatabaseBackup className="h-4 w-4 text-emerald-400" /></div>
          <div>
            <h2 className="text-base font-semibold">Backup diário</h2>
            <p className="text-xs text-slate-400 mt-0.5">Cópia automática todo dia às 3h (últimos 30 dias) com todos os clientes, conversas, fotos, PDFs e APKs. Restaurar só adiciona o que estiver faltando. Arquivos de até 50 GB.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <input ref={fileRef} type="file" accept=".gz,.jsonl,application/gzip" className="hidden" data-testid="backup-upload-input" onChange={onFile} />
          <Button data-testid="backup-upload-btn" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()} className="bg-transparent border-white/[0.12]">
            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
            {progress === null ? "Subir backup" : progress === "restoring" ? "Restaurando…" : `Enviando ${progress}%`}
          </Button>
          <Button data-testid="backup-create-btn" onClick={create} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            <DatabaseBackup className="h-4 w-4 mr-2" /> Fazer backup agora
          </Button>
        </div>
      </div>
      <BackupOptions />
      <div data-testid="backup-list" className="mt-4">
        {items.length === 0 ? <p className="text-xs text-slate-500">Nenhum backup ainda.</p>
          : items.map((b) => <BackupRow key={b.id} b={b} busy={busy} onRestore={onRestore} />)}
      </div>
    </section>
  );
}
