import { useCallback, useState } from "react";
import { FileText, Download } from "lucide-react";
import { API } from "@/lib/api";
import { ImageLightbox } from "@/components/ImageLightbox";
import { AudioPlayer } from "@/components/AudioPlayer";

const ImageThumb = ({ a, url }) => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid={`attachment-image-${a.file_id}`} className="block cursor-zoom-in">
        <img src={url} alt={a.filename} className="rounded-lg max-h-72 w-auto object-contain bg-black/20" />
      </button>
      {open && <ImageLightbox src={url} fileId={a.file_id} filename={a.filename} onClose={close} />}
    </>
  );
};

const formatSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const MessageAttachment = ({ a }) => {
  const url = `${API}/media/${a.file_id}`;
  if (a.sticker)
    return <img data-testid={`attachment-sticker-${a.file_id}`} src={url} alt="Figurinha" className="h-36 w-36 object-contain" />;
  if (a.kind === "image") return <ImageThumb a={a} url={url} />;
  if (a.kind === "video")
    return <video data-testid={`attachment-video-${a.file_id}`} src={url} controls className="rounded-lg max-h-72 w-full bg-black/40" />;
  if (a.kind === "audio") return <AudioPlayer src={url} id={a.file_id} seconds={a.seconds} />;
  return (
    <a href={url} target="_blank" rel="noreferrer" data-testid={`attachment-doc-${a.file_id}`}
      className="flex items-center gap-3 rounded-lg bg-black/20 border border-white/10 px-3 py-2 hover:bg-black/30 transition-colors">
      <FileText className="h-6 w-6 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">{a.filename}</p>
        <p className="text-[10px] opacity-70">{formatSize(a.size)}</p>
      </div>
      <Download className="h-4 w-4 shrink-0 opacity-80" />
    </a>
  );
};
