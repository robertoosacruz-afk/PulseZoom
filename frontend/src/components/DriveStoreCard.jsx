import { useEffect, useState } from "react";
import { HardDrive, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

// Platform owner: new chat photos/audios/files are saved in a chosen Google Drive folder.
export function DriveStoreCard() {
  const [s, setS] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/admin/backups/drive-store").then((r) => { setS(r.data); setName(r.data.folder_name); }).catch(() => {}); }, []);
  if (!s?.available) return null;
  const save = async (on, msg) => {
    setBusy(true);
    try { const r = await api.put("/admin/backups/drive-store", { on, folder_name: name }); setS(r.data); setName(r.data.folder_name); toast.success(msg); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
    setBusy(false);
  };
  return (
    <div data-testid="drive-store-card" className="mt-4 rounded-xl border border-sky-400/20 bg-sky-400/[0.04] p-3 space-y-3">
      <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
        <span className="flex items-center gap-1.5"><HardDrive className="h-3.5 w-3.5 text-sky-300" /> Guardar fotos, áudios e arquivos do chat no Google Drive</span>
        <Switch className="data-[state=unchecked]:bg-slate-600" data-testid="drive-store-toggle" disabled={busy} checked={s.on}
          onCheckedChange={(v) => save(v, v ? "Arquivos novos vão para o Google Drive" : "Arquivos novos voltam para o armazenamento do site")} />
      </label>
      <div className="flex gap-2 max-w-md">
        <Input data-testid="drive-store-folder" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da pasta no Drive" className="h-9 bg-[#1A2130] border-white/[0.08] text-xs" />
        <Button data-testid="drive-store-save" size="sm" disabled={busy} onClick={() => save(s.on, "Pasta salva")} className="h-9 bg-white/10 hover:bg-white/15 text-slate-100">Salvar</Button>
      </div>
      <p data-testid="drive-store-info" className="text-[11px] text-slate-400">
        {s.files} arquivo(s) no Drive. Se o armazenamento do site estiver cheio, os arquivos vão para esta pasta mesmo com a opção desligada.
        {s.folder_url && <a data-testid="drive-store-open" href={s.folder_url} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-0.5 text-sky-300 hover:underline">Abrir pasta <ExternalLink className="h-3 w-3" /></a>}
      </p>
    </div>
  );
}
