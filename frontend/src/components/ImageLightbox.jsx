import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { downloadMedia } from "@/lib/downloadMedia";
import { toast } from "sonner";

let openCount = 0;

// Full-screen photo viewer; the phone's back button (also in the installed app) closes it.
export const ImageLightbox = ({ src, fileId, filename, onClose }) => {
  useEffect(() => {
    openCount += 1;
    toast.dismiss();
    if (!window.history.state?.lightbox) window.history.pushState({ lightbox: true }, "");
    const onPop = () => onClose();
    const onKey = (e) => e.key === "Escape" && window.history.back();
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      openCount -= 1;
      setTimeout(() => { if (!openCount && window.history.state?.lightbox) window.history.back(); }, 0);
    };
  }, [onClose]);
  const close = () => window.history.back();
  const download = (e) => { e.stopPropagation(); downloadMedia(fileId, filename).catch(() => toast.error("Não foi possível baixar")); };

  return createPortal(
    <div data-testid="image-lightbox" onClick={close} className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center animate-in fade-in duration-150">
      <div className="absolute top-0 inset-x-0 flex items-center justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-gradient-to-b from-black/70 to-transparent">
        <button data-testid="lightbox-close-btn" type="button" onClick={close} aria-label="Voltar"
          className="h-11 w-11 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"><X className="h-5 w-5" /></button>
        <p className="text-sm text-white/80 truncate flex-1">{filename}</p>
        <button data-testid="lightbox-download-btn" type="button" onClick={download} aria-label="Baixar"
          className="h-11 w-11 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"><Download className="h-5 w-5" /></button>
      </div>
      <img src={src} alt={filename} onClick={(e) => e.stopPropagation()} className="max-h-[85vh] max-w-[96vw] object-contain select-none" />
    </div>,
    document.body,
  );
};
