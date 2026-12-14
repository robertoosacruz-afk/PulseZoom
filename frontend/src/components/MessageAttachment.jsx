import { useCallback, useRef, useState } from "react";
import { FileText, Download, Maximize2 } from "lucide-react";
import { API } from "@/lib/api";
import { ImageLightbox } from "@/components/ImageLightbox";
import { AudioPlayer } from "@/components/AudioPlayer";
import { PdfViewer } from "@/components/PdfViewer";
import { FileDetails, formatSize } from "@/components/FileDetails";
import { downloadMedia } from "@/lib/downloadMedia";
import { toast } from "sonner";

// every photo shown in the open chat, in screen order, so the viewer can move between them
const chatPhotos = () => [...document.querySelectorAll("[data-photo-src]")].map((b) => ({ src: b.dataset.photoSrc, fileId: b.dataset.photoFile, filename: b.dataset.photoName }));

const ImageThumb = ({ a, url }) => {
  const [open, setOpen] = useState(null);
  const close = useCallback(() => setOpen(null), []);
  const show = () => { const items = chatPhotos(); setOpen({ items, index: Math.max(0, items.findIndex((p) => p.fileId === a.file_id)) }); };
  return (
    <>
      <button type="button" onClick={show} data-testid={`attachment-image-${a.file_id}`} data-photo-src={url} data-photo-file={a.file_id} data-photo-name={a.filename || ""} className="block max-w-full cursor-zoom-in">
        <img src={url} alt={a.filename} className="rounded-lg max-h-72 max-w-full w-auto h-auto object-contain bg-black/20" />
      </button>
      {open && <ImageLightbox src={url} fileId={a.file_id} filename={a.filename} items={open.items} index={open.index} onClose={close} />}
    </>
  );
};

const isPdf = (a) => a.content_type === "application/pdf" || /\.pdf$/i.test(a.filename || "");

// Tap opens the PDF reader (or the file details screen); the arrow downloads straight away.
const DocCard = ({ a }) => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const pdf = isPdf(a);
  const download = (e) => { e.stopPropagation(); downloadMedia(a.file_id, a.filename).catch(() => toast.error("Não foi possível baixar")); };
  return (
    <>
      <div role="button" tabIndex={0} onClick={() => setOpen(true)} onKeyDown={(e) => e.key === "Enter" && setOpen(true)} data-testid={`attachment-doc-${a.file_id}`}
        className="flex items-center gap-3 rounded-lg bg-black/20 border border-white/10 px-3 py-2 hover:bg-black/30 transition-colors cursor-pointer">
        <FileText className={`h-6 w-6 shrink-0 ${pdf ? "text-rose-300" : ""}`} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium truncate">{a.filename}</p>
          <p className="text-[10px] opacity-70">{formatSize(a.size)}{pdf ? " · toque para ler" : ""}</p>
        </div>
        <button type="button" onClick={download} data-testid={`attachment-doc-download-${a.file_id}`} aria-label="Baixar"
          className="h-8 w-8 grid place-items-center rounded-full hover:bg-white/10 shrink-0"><Download className="h-4 w-4 opacity-80" /></button>
      </div>
      {open && (pdf ? <PdfViewer fileId={a.file_id} filename={a.filename} onClose={close} /> : <FileDetails a={a} onClose={close} />)}
    </>
  );
};

export const MessageAttachment = ({ a }) => {
  const url = `${API}/media/${a.file_id}`;
  if (a.sticker)
    return <img data-testid={`attachment-sticker-${a.file_id}`} src={url} alt="Figurinha" className="h-36 w-36 object-contain" />;
  if (a.kind === "image") return <ImageThumb a={a} url={url} />;
  if (a.kind === "video")
    return <ChatVideo id={a.file_id} url={url} />;
  if (a.kind === "audio") return <AudioPlayer src={url} id={a.file_id} seconds={a.seconds} />;
  return <DocCard a={a} />;
};

// Video with seek bar (the server answers byte ranges) and an expand button for full screen.
function ChatVideo({ id, url }) {
  const ref = useRef(null);
  const expand = () => {
    const v = ref.current;
    if (!v) return;
    (v.requestFullscreen || v.webkitRequestFullscreen || v.webkitEnterFullscreen)?.call(v);
  };
  return (
    <div className="relative group">
      <video ref={ref} data-testid={`attachment-video-${id}`} src={url} controls playsInline preload="metadata" className="rounded-lg max-h-72 w-full bg-black/40" />
      <button type="button" data-testid={`attachment-video-expand-${id}`} onClick={expand} title="Expandir"
        className="absolute top-2 right-2 h-8 w-8 grid place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"><Maximize2 className="h-4 w-4" /></button>
    </div>
  );
}
