import { useState } from "react";
import { toast } from "sonner";
import { Smartphone, Plus, Pencil, Trash2, Send, Package, Link2 } from "lucide-react";
import { api, API } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AppFormDialog } from "@/components/apps/AppFormDialog";

const PARTS = [["downloader", "Downloader"], ["ntdown", "NTDown"], ["link", "Link"], ["apk", "APK"]];

function AppCard({ a, i, onSend, onEdit, onDelete }) {
  const [on, setOn] = useState({ downloader: true, ntdown: true, link: true, apk: true, ...(a.last_parts || {}) });
  return (
    <div data-testid={`app-card-${i}`} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 flex gap-3">
      <div className="h-14 w-14 rounded-xl bg-white/[0.04] border border-white/[0.08] grid place-items-center overflow-hidden shrink-0">
        {a.logo ? <img src={`${API}/media/${a.logo.file_id}`} alt={a.name} className="h-full w-full object-cover" /> : <Package className="h-5 w-5 text-slate-500" />}
      </div>
      <div className="flex-1 min-w-0">
        <p data-testid={`app-card-name-${i}`} className="font-semibold text-sm truncate">{a.name}</p>
        <p className="text-[11px] text-slate-400">
          {a.downloader && <>Downloader <span className="font-mono text-slate-200">{a.downloader}</span> · </>}
          {a.ntdown && <>NTDown <span className="font-mono text-slate-200">{a.ntdown}</span></>}
        </p>
        {a.link && <p className="text-[11px] text-sky-300 truncate flex items-center gap-1"><Link2 className="h-3 w-3 shrink-0" />{a.link}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button data-testid={`app-send-${i}`} size="sm" onClick={() => onSend(a, on)} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 text-xs"><Send className="h-3.5 w-3.5 mr-1" /> Enviar</Button>
          {PARTS.filter(([k]) => a[k]).map(([k, l]) => (
            <button key={k} type="button" data-testid={`app-send-${k}-${i}`} aria-pressed={on[k]} onClick={() => setOn((x) => ({ ...x, [k]: !x[k] }))}
              title={on[k] ? `${l} vai junto (toque para tirar)` : `${l} não vai (toque para incluir)`}
              className={`h-7 rounded-full border px-2.5 text-[11px] transition-colors ${on[k] ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300" : "border-white/[0.1] text-slate-500 line-through"}`}>{l}</button>
          ))}
          <button type="button" data-testid={`app-edit-${i}`} onClick={() => onEdit(a)} title="Editar" className="ml-auto h-8 w-8 grid place-items-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]"><Pencil className="h-3.5 w-3.5" /></button>
          <button type="button" data-testid={`app-delete-${i}`} onClick={() => onDelete(a)} title="Apagar" className="h-8 w-8 grid place-items-center rounded-md text-slate-400 hover:text-rose-300 hover:bg-white/[0.06]"><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      </div>
    </div>
  );
}

// Chat header button: the app catalog (logo, Downloader / NTDown codes, APK, browser link), one tap sends it.
export function AppCatalogButton({ conversationId, onSent }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [edit, setEdit] = useState(undefined);
  const load = () => api.get("/app-catalog").then((r) => setList(r.data)).catch(() => setList([]));
  const show = (v) => { setOpen(v); if (v) { setList(null); load(); } };  // fresh cards so each starts with the last send's items on/off
  const send = async (a, on) => {
    try { await api.post(`/conversations/${conversationId}/send-app/${a.id}`, on); toast.success(`${a.name} enviado`); onSent?.(); setOpen(false); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível enviar"); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Apagar o aplicativo ${a.name}?`)) return;
    await api.delete(`/app-catalog/${a.id}`).then(load).catch(() => toast.error("Não foi possível apagar"));
  };
  return (
    <>
      <Button data-testid="chat-apps-btn" variant="outline" onClick={() => show(true)} title="Aplicativos" className="h-9 px-2.5 bg-transparent border-white/[0.08] text-xs text-slate-200 hover:text-emerald-300">
        <Smartphone className="h-3.5 w-3.5 sm:mr-1.5" /><span className="hidden sm:inline">Apps</span>
      </Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent data-testid="app-catalog-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Aplicativos</DialogTitle></DialogHeader>
          <Button data-testid="app-new-btn" variant="outline" onClick={() => setEdit(null)} className="w-full border-dashed border-white/[0.15] bg-transparent text-sm"><Plus className="h-4 w-4 mr-1" /> Novo aplicativo</Button>
          <div className="space-y-2">
            {list === null && <p className="text-sm text-slate-500">Carregando…</p>}
            {list?.length === 0 && <p data-testid="app-catalog-empty" className="text-sm text-slate-500">Nenhum aplicativo ainda. Cadastre com logo, códigos Downloader e NTDown, APK e link.</p>}
            {(list || []).map((a, i) => <AppCard key={a.id} a={a} i={i} onSend={send} onEdit={setEdit} onDelete={remove} />)}
          </div>
        </DialogContent>
      </Dialog>
      <AppFormDialog open={edit !== undefined} app={edit} onOpenChange={(v) => !v && setEdit(undefined)} onSaved={load} />
    </>
  );
}
