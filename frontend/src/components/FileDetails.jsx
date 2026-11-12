import { FileText } from "lucide-react";
import { MediaOverlay } from "@/components/MediaOverlay";
import { downloadMedia } from "@/lib/downloadMedia";
import { toast } from "sonner";

export const formatSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
const ext = (n) => (n?.includes(".") ? n.split(".").pop().toUpperCase().slice(0, 5) : "ARQ");

// Details screen for files the phone can't show in the app (APK, Word, Excel, ZIP…).
export const FileDetails = ({ a, onClose }) => {
  const download = () => downloadMedia(a.file_id, a.filename).then(() => toast.success("Download iniciado")).catch(() => toast.error("Não foi possível baixar"));
  return (
    <MediaOverlay testId="file-details" fileId={a.file_id} filename={a.filename} onClose={onClose}>
      <div className="absolute inset-0 grid place-items-center p-6">
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#0E121B] p-6 text-center space-y-4">
          <div className="mx-auto h-20 w-16 rounded-lg bg-emerald-500/10 border border-emerald-500/30 grid place-items-center relative">
            <FileText className="h-7 w-7 text-emerald-300" />
            <span className="absolute -bottom-2 px-1.5 rounded bg-emerald-500 text-emerald-950 text-[10px] font-bold">{ext(a.filename)}</span>
          </div>
          <div>
            <p data-testid="file-details-name" className="text-base font-medium text-slate-100 break-all">{a.filename}</p>
            <p data-testid="file-details-size" className="text-xs text-slate-400 mt-1">{formatSize(a.size)}{a.content_type ? ` · ${a.content_type}` : ""}</p>
          </div>
          <button data-testid="file-details-download" type="button" onClick={download}
            className="w-full h-11 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold transition-colors">Baixar arquivo</button>
        </div>
      </div>
    </MediaOverlay>
  );
};
