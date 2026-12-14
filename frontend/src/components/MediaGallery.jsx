import { useCallback, useEffect, useState } from "react";
import { api, API } from "@/lib/api";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { FileText, Images, Loader2, Play } from "lucide-react";
import { ImageLightbox } from "@/components/ImageLightbox";
import { PdfViewer } from "@/components/PdfViewer";
import { FileDetails, formatSize } from "@/components/FileDetails";
import { MediaOverlay } from "@/components/MediaOverlay";

const TABS = [["photos", "Fotos e vídeos"], ["pdfs", "PDFs"], ["files", "Arquivos"]];
const when = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "2-digit" });
const who = (m) => (m.author === "customer" ? "Cliente" : m.author_name || "Equipe");

const Thumb = ({ m, onOpen }) => {
  const a = m.attachment;
  return (
    <button data-testid={`gallery-photo-${m.id}`} type="button" onClick={() => onOpen(m)} title={`${who(m)} · ${when(m.created_at)}`}
      className="relative aspect-square rounded-lg overflow-hidden bg-black/30 group">
      {a.kind === "video"
        ? <><video src={`${API}/media/${a.file_id}`} preload="metadata" muted className="w-full h-full object-cover" /><Play className="absolute inset-0 m-auto h-7 w-7 text-white drop-shadow" /></>
        : <img src={`${API}/media/${a.file_id}`} alt={a.filename} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />}
    </button>
  );
};

const FileRow = ({ m, onOpen }) => (
  <button data-testid={`gallery-file-${m.id}`} type="button" onClick={() => onOpen(m)}
    className="w-full flex items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05] px-3 py-2.5 text-left transition-colors">
    <FileText className={`h-6 w-6 shrink-0 ${m.attachment.content_type === "application/pdf" ? "text-rose-300" : "text-emerald-300"}`} />
    <div className="min-w-0 flex-1">
      <p className="text-sm truncate">{m.attachment.filename}</p>
      <p className="text-[11px] text-slate-500">{formatSize(m.attachment.size)} · {who(m)} · {when(m.created_at)}</p>
    </div>
  </button>
);

// Chat header button + side panel with every photo, PDF and file exchanged with this customer.
export const MediaGallery = ({ conversationId, open: openProp, onOpenChange, triggerClassName = "" }) => {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = onOpenChange ?? setOpenState;
  const [tab, setTab] = useState("photos");
  const [items, setItems] = useState(null);
  const [view, setView] = useState(null);
  const close = useCallback(() => { setView(null); setOpen(true); }, []);
  const show = (m) => { setOpen(false); setView(m); };

  useEffect(() => {
    if (!open) return;
    setItems(null);
    api.get(`/conversations/${conversationId}/media`, { params: { tab } }).then((r) => setItems(r.data)).catch(() => setItems([]));
  }, [open, tab, conversationId]);

  const a = view?.attachment;
  const photos = (tab === "photos" ? items || [] : []).filter((m) => m.attachment.kind === "image").map((m) => ({ src: `${API}/media/${m.attachment.file_id}`, fileId: m.attachment.file_id, filename: m.attachment.filename }));
  const viewer = a && (a.kind === "video" ? (
    <MediaOverlay testId="video-viewer" fileId={a.file_id} filename={a.filename} onClose={close} onBackdrop={false}>
      <video src={`${API}/media/${a.file_id}`} controls autoPlay playsInline className="absolute inset-0 m-auto max-h-full max-w-full" />
    </MediaOverlay>
  ) : a.kind === "image" ? <ImageLightbox src={`${API}/media/${a.file_id}`} fileId={a.file_id} filename={a.filename} onClose={close} items={photos} index={Math.max(0, photos.findIndex((p) => p.fileId === a.file_id))} />
    : a.content_type === "application/pdf" ? <PdfViewer fileId={a.file_id} filename={a.filename} onClose={close} />
      : <FileDetails a={a} onClose={close} />);

  return (
    <>
    {viewer}
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button data-testid="chat-gallery-btn" variant="ghost" size="icon" title="Fotos e arquivos do cliente" className={`h-9 w-9 text-slate-300 ${triggerClassName}`}><Images className="h-4 w-4" /></Button>
      </SheetTrigger>
      <SheetContent data-testid="chat-gallery" className="bg-[#0E121B] border-white/[0.08] text-slate-100 w-full sm:max-w-md flex flex-col">
        <SheetHeader><SheetTitle className="text-slate-100">Fotos e arquivos</SheetTitle></SheetHeader>
        <div className="flex gap-1 bg-[#111622] p-1 rounded-lg border border-white/[0.06]">
          {TABS.map(([k, l]) => (
            <button key={k} data-testid={`gallery-tab-${k}`} type="button" onClick={() => setTab(k)}
              className={`flex-1 text-xs py-1.5 rounded-md transition-colors ${tab === k ? "bg-emerald-500/15 text-emerald-300 font-semibold" : "text-slate-400 hover:text-slate-200"}`}>{l}</button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto -mx-1 px-1">
          {!items && <Loader2 className="h-5 w-5 animate-spin text-emerald-400 mx-auto mt-10" />}
          {items?.length === 0 && <p data-testid="gallery-empty" className="text-sm text-slate-500 text-center mt-10">Nada por aqui ainda.</p>}
          {items?.length > 0 && (tab === "photos"
            ? <div className="grid grid-cols-3 gap-1.5">{items.map((m) => <Thumb key={m.id} m={m} onOpen={show} />)}</div>
            : <div className="space-y-1.5">{items.map((m) => <FileRow key={m.id} m={m} onOpen={show} />)}</div>)}
        </div>
      </SheetContent>
    </Sheet>
    </>
  );
};
