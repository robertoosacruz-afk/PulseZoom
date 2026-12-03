import { useEffect, useRef, useState } from "react";
import { Palette, Upload, RotateCcw, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useBrand } from "@/context/BrandContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Admin: the system name and logo shown on the login page, sidebar, browser tab and WhatsApp signature.
export function BrandCard() {
  const brand = useBrand();
  const [name, setName] = useState(brand.name);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => setName(brand.name), [brand.name]);

  const run = async (fn, msg) => {
    setBusy(true);
    try { await fn(); await brand.reload(); toast.success(msg); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); } finally { setBusy(false); }
  };
  const upload = (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    const form = new FormData(); form.append("file", f);
    run(() => api.post("/branding/logo", form), "Logo atualizada");
  };

  return (
    <section data-testid="settings-brand" className="bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
      <div className="flex gap-3">
        <div className="h-9 w-9 rounded-lg bg-emerald-500/10 grid place-items-center shrink-0"><Palette className="h-4 w-4 text-emerald-400" /></div>
        <div>
          <h2 className="text-base font-semibold">Marca do sistema</h2>
          <p className="text-xs text-slate-400 mt-0.5">Nome e logo na tela de login, no menu e na assinatura das mensagens do WhatsApp.</p>
        </div>
      </div>
      <div className="mt-5 flex flex-col sm:flex-row gap-5 sm:items-center">
        <img data-testid="brand-logo-preview" src={brand.logo} alt={brand.name} className="h-20 w-48 object-contain rounded-lg border border-white/[0.08] bg-[#0A0D14]" />
        <div className="flex-1 space-y-3">
          <div className="flex gap-2">
            <Input data-testid="brand-name-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="h-10 bg-[#1A2130] border-white/[0.08]" />
            <Button data-testid="brand-name-save" disabled={busy || !name.trim()} onClick={() => run(() => api.put("/branding", { name }), "Nome salvo")}
              className="h-10 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" data-testid="brand-logo-input" onChange={upload} />
            <Button data-testid="brand-logo-btn" variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()} className="bg-transparent border-white/[0.08]">
              <Upload className="h-3.5 w-3.5 mr-1.5" /> Trocar logo
            </Button>
            {brand.custom && (
              <Button data-testid="brand-logo-reset" variant="ghost" size="sm" disabled={busy} onClick={() => run(() => api.delete("/branding/logo"), "Logo padrão restaurada")} className="text-slate-400">
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Logo padrão
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
