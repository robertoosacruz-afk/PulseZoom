import { useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, API } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

// Subscriber's own logo (shown in its sidebar).
export const CompanyLogoCard = () => {
  const { user, refresh } = useAuth();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const logo = user?.company_logo_id;
  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      await api.post("/company/logo", form);
      await refresh();
      toast.success("Logotipo atualizado");
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível enviar o logotipo"); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await api.delete("/company/logo"); await refresh(); toast.success("Logotipo removido"); }
    catch { toast.error("Não foi possível remover"); } finally { setBusy(false); }
  };
  return (
    <section data-testid="company-logo-card" className="rounded-2xl border border-white/[0.08] bg-[#111622]/90 p-6">
      <h2 className="text-base font-semibold">Logotipo da empresa</h2>
      <p className="text-sm text-slate-400 mt-1">Aparece no menu lateral para toda a sua equipe. PNG, JPG, WEBP ou GIF até 5 MB.</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <div className="h-20 w-56 rounded-lg border border-white/[0.08] bg-black/30 grid place-items-center overflow-hidden">
          {logo ? <img data-testid="company-logo-preview" src={`${API}/media/${logo}`} alt={user?.company_name} className="h-full w-full object-contain" />
            : <span className="text-xs text-slate-500">Sem logotipo</span>}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" data-testid="company-logo-input" onChange={upload} />
        <button data-testid="company-logo-upload" disabled={busy} onClick={() => input.current?.click()}
          className="h-9 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-emerald-950 hover:bg-emerald-400 disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {logo ? "Trocar logotipo" : "Enviar logotipo"}
        </button>
        {logo && (
          <button data-testid="company-logo-remove" disabled={busy} onClick={remove} className="h-9 inline-flex items-center gap-1.5 px-3 text-sm text-rose-300 hover:text-rose-200">
            <Trash2 className="h-4 w-4" /> Remover
          </button>
        )}
      </div>
    </section>
  );
};
