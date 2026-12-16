import { useState } from "react";
import { toast } from "sonner";
import { Store } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Owner: turn a subscriber into a reseller and set what it owes per active company each month.
export function ResellerToggle({ c, onDone }) {
  const [on, setOn] = useState(!!c.is_reseller);
  const [fee, setFee] = useState(((c.reseller_fee_cents || 0) / 100).toFixed(2).replace(".", ","));
  const save = async () => {
    try {
      await api.post(`/admin/companies/${c.id}/reseller`, { enabled: on, fee_cents: Math.round(Number(fee.replace(/\./g, "").replace(",", ".")) * 100) || 0 });
      toast.success(on ? "Revenda ativada" : "Revenda desativada"); onDone();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid={`company-reseller-${c.id}`} className={`h-8 rounded-md border px-3 text-xs inline-flex items-center gap-1 ${c.is_reseller ? "border-sky-400/50 text-sky-300 bg-sky-500/10" : "border-white/[0.1] text-slate-400"}`}>
          <Store className="h-3.5 w-3.5" /> {c.is_reseller ? `Revenda · ${brl(c.reseller_fee_cents || 0)}/empresa` : "Tornar revenda"}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 bg-[#111622] border-white/[0.08] text-slate-100 space-y-3">
        <label className="flex items-center gap-2 text-sm"><Switch data-testid={`company-reseller-switch-${c.id}`} checked={on} onCheckedChange={setOn} /> É revenda</label>
        <p className="text-[11px] text-slate-400">A revenda ganha um link de cadastro próprio, define o preço e o teste grátis e recebe no Mercado Pago dela.</p>
        <div>
          <p className="text-[11px] text-slate-400 mb-1">Quanto ela te paga por empresa ativa, por mês (R$)</p>
          <Input data-testid={`company-reseller-fee-${c.id}`} value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" className="h-9 bg-[#0B0E14] border-white/[0.1]" />
        </div>
        <Button data-testid={`company-reseller-save-${c.id}`} size="sm" onClick={save} className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Salvar</Button>
      </PopoverContent>
    </Popover>
  );
}
