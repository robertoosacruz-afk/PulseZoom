import { useCallback, useState } from "react";
import { FileText, Download } from "lucide-react";
import { API } from "@/lib/api";
import { ImageLightbox } from "@/components/ImageLightbox";
import { AudioPlayer } from "@/components/AudioPlayer";
import { PdfViewer } from "@/components/PdfViewer";
import { FileDetails, formatSize } from "@/components/FileDetails";
import { downloadMedia } from "@/lib/downloadMedia";
import { toast } from "sonner";

const ImageThumb = ({ a, url }) => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid={`attachment-image-${a.file_id}`} className="block max-w-full cursor-zoom-in">
        <img src={url} alt={a.filename} className="rounded-lg max-h-72 max-w-full w-auto h-auto object-contain bg-black/20" />
      </button>
      {open && <ImageLightbox src={url} fileId={a.file_id} filename={a.filename} onClose={close} />}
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
    return <video data-testid={`attachment-video-${a.file_id}`} src={url} controls className="rounded-lg max-h-72 w-full bg-black/40" />;
  if (a.kind === "audio") return <AudioPlayer src={url} id={a.file_id} seconds={a.seconds} />;
  return <DocCard a={a} />;
};
