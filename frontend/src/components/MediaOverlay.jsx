import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { downloadMedia } from "@/lib/downloadMedia";
import { useBackClose } from "@/lib/useBackClose";
import { toast } from "sonner";

export const OverlayButton = ({ testId, label, onClick, children }) => (
  <button data-testid={testId} type="button" onClick={onClick} aria-label={label} title={label}
    className="h-11 w-11 shrink-0 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors">{children}</button>
);

// Full-screen shell shared by the photo, PDF and file viewers: back/close, title, download.
export const MediaOverlay = ({ testId, fileId, filename, subtitle, onClose, extra, onBackdrop = true, children }) => {
  const close = useBackClose(onClose);
  const download = (e) => { e.stopPropagation(); downloadMedia(fileId, filename).catch(() => toast.error("Não foi possível baixar")); };
  return createPortal(
    <div data-testid={testId} onClick={onBackdrop ? close : undefined} className="fixed inset-0 z-[100] bg-black/95 flex flex-col animate-in fade-in duration-150">
      <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-black/60 backdrop-blur-md border-b border-white/[0.06]">
        <OverlayButton testId={`${testId}-close-btn`} label="Voltar" onClick={close}><X className="h-5 w-5" /></OverlayButton>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-white truncate">{filename}</p>
          {subtitle && <p data-testid={`${testId}-subtitle`} className="text-[11px] text-white/60">{subtitle}</p>}
        </div>
        {extra}
        <OverlayButton testId={`${testId}-download-btn`} label="Baixar" onClick={download}><Download className="h-5 w-5" /></OverlayButton>
      </div>
      <div className="flex-1 min-h-0 relative">{children}</div>
    </div>,
    document.body,
  );
};
