import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ImagePlus, Package, Loader2, X } from "lucide-react";
import { api, API } from "@/lib/api";
import { prepareUpload } from "@/lib/chunkedUpload";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

const EMPTY = { name: "", downloader: "", ntdown: "", link: "", notes: "", logo: null, apk: null };
const fcls = "bg-[#0B0F17] border-white/[0.08] text-slate-100";
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

function FilePick({ id, accept, label, icon: Icon, file, onPicked, onClear }) {
  const ref = useRef(null);
  const [pct, setPct] = useState(null);
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setPct(0);
    try {
      const fields = await prepareUpload(f, setPct);
      const fd = new FormData();
      if (fields.file) fd.append("file", fields.file); else fd.append("upload_id", fields.upload_id);
      onPicked((await api.post("/app-catalog/file", fd)).data);
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível enviar o arquivo"); }
    finally { setPct(null); }
  };
  return (
    <div className="flex items-center gap-2 text-xs">
      <input ref={ref} type="file" accept={accept} className="hidden" data-testid={`app-form-${id}-input`} onChange={pick} />
      <button type="button" data-testid={`app-form-${id}-btn`} disabled={pct !== null} onClick={() => ref.current?.click()}
        className="h-9 rounded-md border border-white/[0.1] px-3 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 inline-flex items-center gap-1.5 transition-colors disabled:opacity-60">
        {pct !== null ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {pct}%</> : <><Icon className="h-3.5 w-3.5" /> {file ? `Trocar ${label}` : `Anexar ${label}`}</>}
      </button>
      {file && <span data-testid={`app-form-${id}-name`} className="truncate max-w-[180px] text-slate-400">{file.filename}{file.size ? ` · ${mb(file.size)}` : ""}</span>}
      {file && <button type="button" data-testid={`app-form-${id}-clear`} onClick={onClear} className="text-slate-500 hover:text-rose-300"><X className="h-3.5 w-3.5" /></button>}
    </div>
  );
}

// Create / edit one app of the catalog.
export function AppFormDialog({ open, app, onOpenChange, onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF(app ? { ...EMPTY, ...app } : EMPTY); }, [open, app]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!f.name.trim()) return toast.error("Informe o nome do aplicativo");
    if (f.link && !/^https?:\/\//i.test(f.link.trim())) return toast.error("O link precisa começar com http:// ou https://");
    setBusy(true);
    try {
      const body = { ...f, name: f.name.trim() };
      const r = app ? await api.put(`/app-catalog/${app.id}`, body) : await api.post("/app-catalog", body);
      toast.success("Aplicativo salvo"); onSaved(r.data); onOpenChange(false);
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="app-form-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-lg max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{app ? "Editar aplicativo" : "Novo aplicativo"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-16 w-16 rounded-xl bg-white/[0.04] border border-white/[0.08] grid place-items-center overflow-hidden shrink-0">
              {f.logo ? <img data-testid="app-form-logo-preview" src={`${API}/media/${f.logo.file_id}`} alt="" className="h-full w-full object-cover" /> : <Package className="h-6 w-6 text-slate-500" />}
            </div>
            <FilePick id="logo" accept="image/*" label="logo" icon={ImagePlus} file={f.logo} onPicked={(a) => setF((x) => ({ ...x, logo: a }))} onClear={() => setF((x) => ({ ...x, logo: null }))} />
          </div>
          <Input data-testid="app-form-name" value={f.name} onChange={set("name")} placeholder="Nome do aplicativo (ex.: Azonix Player)" className={fcls} />
          <div className="grid grid-cols-2 gap-2">
            <Input data-testid="app-form-downloader" value={f.downloader} onChange={set("downloader")} placeholder="Código Downloader" className={fcls} />
            <Input data-testid="app-form-ntdown" value={f.ntdown} onChange={set("ntdown")} placeholder="Código NTDown" className={fcls} />
          </div>
          <Input data-testid="app-form-link" value={f.link} onChange={set("link")} placeholder="Link para baixar pelo navegador (https://...)" className={fcls} />
          <FilePick id="apk" accept=".apk,application/vnd.android.package-archive" label="APK" icon={Package} file={f.apk} onPicked={(a) => setF((x) => ({ ...x, apk: a }))} onClear={() => setF((x) => ({ ...x, apk: null }))} />
          <Textarea data-testid="app-form-notes" value={f.notes} onChange={set("notes")} rows={3} placeholder="Observações para o cliente (opcional): como instalar, usuário de teste..." className={fcls} />
        </div>
        <DialogFooter>
          <Button data-testid="app-form-save" disabled={busy} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950">{busy ? "Salvando…" : "Salvar aplicativo"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
