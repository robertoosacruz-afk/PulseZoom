import { useRef, useState } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, API } from "@/lib/api";

export const lbImg = (company, fid) => (fid ? `${API}/launcher/${company}/img/${fid}` : null);
export const fmtD = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
export const STATE = {
  active: ["Ativo", "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"],
  expired: ["Vencido", "text-rose-300 border-rose-500/40 bg-rose-500/10"],
  blocked: ["Bloqueado", "text-orange-300 border-orange-500/40 bg-orange-500/10"],
  inactive: ["Não ativado", "text-slate-300 border-white/15 bg-white/5"],
};
export const errMsg = (e, fallback = "Não foi possível") => (typeof e?.response?.data?.detail === "string" ? e.response.data.detail : fallback);
export const inputSm = "h-9 rounded-md bg-[#0A0D14] border border-white/[0.08] px-3 text-sm outline-none focus:border-emerald-500/50";
export const inputCls = "w-full h-9 rounded-md bg-[#0A0D14] border border-white/[0.08] px-3 text-sm outline-none focus:border-emerald-500/50";

// Square image picker that uploads to /launcher/files and returns the file id.
export function ImagePick({ company, value, onChange, testId, label = "Imagem", wide }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", f);
      onChange((await api.post("/launcher/files", form)).data.file_id);
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível enviar a imagem"); }
    finally { setBusy(false); }
  };
  const src = lbImg(company, value);
  return (
    <button type="button" data-testid={testId} onClick={() => ref.current?.click()}
      className={`${wide ? "w-40 h-20" : "w-20 h-20"} shrink-0 rounded-lg border border-dashed border-white/15 bg-[#0A0D14] grid place-items-center overflow-hidden hover:border-emerald-500/50 transition-colors`}>
      {busy ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : src ? <img src={src} alt="" className="w-full h-full object-cover" />
        : <span className="text-[10px] text-slate-500 flex flex-col items-center gap-1"><ImagePlus className="h-5 w-5" />{label}</span>}
      <input ref={ref} type="file" accept="image/*" hidden onChange={pick} />
    </button>
  );
}
