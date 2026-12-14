import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Gift } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { centsInput, toCents } from "@/components/gestao/shared";

// Automatic referral discount: when a referred client pays the 1st monthly charge, whoever referred them ("Indicado por") gets it.
export function ReferralSettings() {
  const [cfg, setCfg] = useState(null);
  const [value, setValue] = useState("");
  useEffect(() => { api.get("/gestao/referral-settings").then((r) => { setCfg(r.data); setValue(r.data.cents ? centsInput(r.data.cents) : ""); }).catch(() => {}); }, []);
  if (!cfg) return null;
  const save = async (enabled = cfg.enabled) => {
    try { const r = await api.put("/gestao/referral-settings", { enabled, cents: toCents(value) || 0 }); setCfg(r.data); toast.success("Indicação automática salva"); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
  };
  return (
    <section data-testid="gfin-referral" className="mt-3 rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4">
      <div className="flex items-center gap-2">
        <Gift className="h-4 w-4 text-amber-300" />
        <p className="font-semibold text-sm flex-1">Indicação automática</p>
        <Switch data-testid="gfin-referral-toggle" checked={cfg.enabled} onCheckedChange={(v) => save(v)} />
      </div>
      <p className="text-xs text-slate-400 mt-1">Quando um cliente com "Indicado por" preenchido pagar a 1ª mensalidade, quem indicou ganha este desconto sozinho (na mensalidade em aberto, ou na próxima). Fica no histórico de quem ganhou.</p>
      <div className="mt-3 flex items-center gap-2">
        <input data-testid="gfin-referral-value" inputMode="decimal" placeholder="R$ 10,00" value={value} onChange={(e) => setValue(e.target.value)}
          className="h-9 w-32 rounded-md bg-[#0B0E14] border border-white/[0.08] px-2 text-sm" />
        <button type="button" data-testid="gfin-referral-save" onClick={() => save()} className="h-9 px-3 rounded-md bg-white/10 hover:bg-white/15 text-xs">Salvar valor</button>
      </div>
    </section>
  );
}
