import { useEffect, useState } from "react";
import { api, API } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Download, ImageIcon, Megaphone, Plus, Send, Trash2, Wand2 } from "lucide-react";
import { ImageEditor } from "@/components/ImageEditor";
import { fetchMediaFile } from "@/lib/downloadMedia";
import { prepareUpload } from "@/lib/chunkedUpload";
import { BroadcastDialog } from "@/components/BroadcastDialog";
import { BroadcastProgress } from "@/components/BroadcastProgress";
import { toast } from "sonner";
import { BannerFormDialog } from "@/components/BannerFormDialog";
import { ForwardDialog } from "@/components/ForwardDialog";
import { downloadMedia } from "@/lib/downloadMedia";

const BannerCard = ({ b, onSend, onDelete, onBroadcast, onEdit }) => {
  const download = () => downloadMedia(b.image.file_id, b.image.filename).catch(() => toast.error("Não foi possível baixar"));
  return (
    <div data-testid={`banner-card-${b.id}`} className="group rounded-xl border border-white/[0.06] bg-[#0E121B] overflow-hidden flex flex-col">
      <a href={`${API}/media/${b.image.file_id}`} target="_blank" rel="noreferrer" className="block bg-black/30 aspect-video overflow-hidden">
        <img src={`${API}/media/${b.image.file_id}`} alt={b.title} loading="lazy" className="w-full h-full object-contain group-hover:scale-[1.02] transition-transform duration-300" />
      </a>
      <div className="p-3 flex flex-col gap-2 flex-1">
        <p data-testid={`banner-title-${b.id}`} className="text-sm font-medium truncate">{b.title}</p>
        <p className="text-[11px] text-slate-500 -mt-1.5">por {b.created_by_name}</p>
        <div className="flex items-center gap-1.5 mt-auto">
          <Button data-testid={`banner-download-${b.id}`} size="sm" variant="outline" onClick={download} className="h-8 flex-1 bg-transparent border-white/[0.08]"><Download className="h-3.5 w-3.5 mr-1" /> Baixar</Button>
          <Button data-testid={`banner-send-${b.id}`} size="sm" onClick={() => onSend(b)} className="h-8 flex-1 bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Send className="h-3.5 w-3.5 mr-1" /> Enviar</Button>
          <Button data-testid={`banner-edit-${b.id}`} size="icon" variant="ghost" title="Editar imagem" onClick={() => onEdit(b)} className="h-8 w-8 text-slate-400 hover:text-emerald-300"><Wand2 className="h-3.5 w-3.5" /></Button>
          <Button data-testid={`banner-delete-${b.id}`} size="icon" variant="ghost" onClick={() => onDelete(b)} className="h-8 w-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></Button>
        </div>
        <Button data-testid={`banner-broadcast-${b.id}`} size="sm" variant="outline" onClick={() => onBroadcast(b)}
          className="h-8 bg-transparent border-amber-500/30 text-amber-300 hover:bg-amber-500/10 hover:text-amber-200"><Megaphone className="h-3.5 w-3.5 mr-1" /> Enviar em massa (vencimentos)</Button>
      </div>
    </div>
  );
};

export default function Banners() {
  const [items, setItems] = useState([]);
  const [formOpen, setFormOpen] = useState(false);
  const [sending, setSending] = useState(null);
  const [broadcast, setBroadcast] = useState(null);
  const [progressKey, setProgressKey] = useState(0);
  const [editing, setEditing] = useState(null);
  const openEditor = async (b) => {
    try { setEditing({ b, file: await fetchMediaFile(b.image.file_id, b.image.filename, b.image.content_type) }); }
    catch { toast.error("Não foi possível abrir a imagem"); }
  };
  const saveEdited = async (file) => {
    const b = editing.b;
    setEditing(null);
    try {
      const fields = await prepareUpload(file);
      const form = new FormData();
      if (fields.file) form.append("file", fields.file); else form.append("upload_id", fields.upload_id);
      await api.put(`/banners/${b.id}/image`, form);
      toast.success("Banner atualizado");
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar o banner"); }
  };
  const load = () => api.get("/banners").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const remove = async (b) => {
    if (!window.confirm(`Excluir o banner "${b.title}"?`)) return;
    try { await api.delete(`/banners/${b.id}`); toast.success("Banner excluído"); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível excluir"); }
  };

  return (
    <div data-testid="banners-page" className="h-full overflow-y-auto p-4 sm:p-8">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold inline-flex items-center gap-2"><ImageIcon className="h-5 w-5 text-emerald-300" /> Banners</h1>
            <p className="text-sm text-slate-400 mt-1">Artes prontas para baixar ou enviar direto aos clientes.</p>
          </div>
          <Button data-testid="banner-new-btn" onClick={() => setFormOpen(true)} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Plus className="h-4 w-4 mr-1" /> Novo banner</Button>
        </div>
        <BroadcastProgress refreshKey={progressKey} />
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((b) => <BannerCard key={b.id} b={b} onSend={setSending} onDelete={remove} onBroadcast={setBroadcast} onEdit={openEditor} />)}
        </div>
        {items.length === 0 && <p data-testid="banners-empty" className="text-sm text-slate-500 py-16 text-center">Nenhum banner ainda. Clique em "Novo banner".</p>}
      </div>
      <BannerFormDialog open={formOpen} onOpenChange={setFormOpen} onSaved={load} />
      <ForwardDialog message={sending} onOpenChange={(o) => !o && setSending(null)}
        sendUrl={sending && `/banners/${sending.id}/send`} withCaption title="Enviar banner" description="Vai como imagem, com sua assinatura." actionLabel="Enviar" />
      {editing && <ImageEditor files={[editing.file]} withCaption={false} onCancel={() => setEditing(null)} onSend={([r]) => saveEdited(r.file)} />}
      <BroadcastDialog banner={broadcast} onOpenChange={(o) => !o && setBroadcast(null)} onStarted={() => setProgressKey((k) => k + 1)} />
    </div>
  );
}
