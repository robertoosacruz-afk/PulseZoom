import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Sun } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";

// Morning WhatsApp to the owner: due today, tomorrow and overdue (count + value), once a day at the chosen time.
export function DailySummarySettings() {
  const [cfg, setCfg] = useState(null);
  useEffect(() => { api.get("/gestao/daily-summary").then((r) => setCfg(r.data)).catch(() => {}); }, []);
  if (!cfg) return null;
  const save = async (next = cfg) => {
    try { const r = await api.put("/gestao/daily-summary", next); setCfg(r.data); toast.success("Resumo diário salvo"); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
  };
  const cls = "h-9 rounded-md bg-[#0B0E14] border border-white/[0.08] px-2 text-sm [color-scheme:dark]";
  return (
    <section data-testid="gfin-daily-summary" className="mt-3 rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4">
      <div className="flex items-center gap-2">
        <Sun className="h-4 w-4 text-amber-300" />
        <p className="font-semibold text-sm flex-1">Resumo diário no WhatsApp</p>
        <Switch data-testid="gfin-daily-toggle" checked={cfg.enabled} onCheckedChange={(v) => save({ ...cfg, enabled: v })} />
      </div>
      <p className="text-xs text-slate-400 mt-1">Todo dia, no horário escolhido, o WhatsApp da empresa manda para o seu número quantos vencem hoje, amanhã e quantos estão vencidos, com os valores.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input data-testid="gfin-daily-phone" placeholder="Seu WhatsApp com DDD" value={cfg.phone} onChange={(e) => setCfg({ ...cfg, phone: e.target.value })} className={`${cls} w-48`} />
        <input data-testid="gfin-daily-time" type="time" value={cfg.time} onChange={(e) => setCfg({ ...cfg, time: e.target.value })} className={`${cls} w-28`} />
        <button type="button" data-testid="gfin-daily-save" onClick={() => save()} className="h-9 px-3 rounded-md bg-white/10 hover:bg-white/15 text-xs">Salvar</button>
      </div>
    </section>
  );
}
