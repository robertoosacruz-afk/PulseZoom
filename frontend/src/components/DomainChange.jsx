import { useState } from "react";
import dayjs from "dayjs";
import { toast } from "sonner";
import { Loader2, ArrowRightLeft } from "lucide-react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const STATUS = {
  pending: ["Aguardando a VPS (até 5 minutos)", "text-amber-300 border-amber-500/30 bg-amber-500/[0.06]"],
  applying: ["Trocando na VPS…", "text-amber-300 border-amber-500/30 bg-amber-500/[0.06]"],
  done: ["Domínio trocado", "text-emerald-300 border-emerald-500/30 bg-emerald-500/[0.06]"],
  failed: ["Não deu certo", "text-rose-300 border-rose-500/30 bg-rose-500/[0.06]"],
};

// Change the domain of an installed system from the panel: the VPS picks it up on its 5-minute check and reports back.
export function DomainChange({ c, onChanged }) {
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const ch = c.domain_change;
  const send = async () => {
    if (!window.confirm(`Trocar o domínio de ${c.name} para ${domain.trim()}? O domínio novo já precisa apontar (registro A) para o IP da VPS.`)) return;
    setBusy(true);
    try { await api.post(`/releases/admin/codes/${c.id}/change-domain`, { domain }); toast.success("Pedido enviado. A VPS troca em até 5 minutos."); setDomain(""); onChanged?.(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível pedir a troca"); }
    finally { setBusy(false); }
  };
  const [label, cls] = STATUS[ch?.status] || [];
  return (
    <div data-testid={`domain-change-${c.id}`} className="space-y-2">
      <p className="text-[11px] text-slate-500 flex items-center gap-1"><ArrowRightLeft className="h-3 w-3" /> Trocar o domínio do sistema instalado{c.domain ? ` (hoje: ${c.domain})` : ""}</p>
      <div className="flex flex-wrap gap-2">
        <Input data-testid={`domain-change-input-${c.id}`} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="novo.dominio.com.br" className="h-9 flex-1 min-w-[180px] bg-[#1A2130] border-white/[0.08] text-xs" />
        <Button data-testid={`domain-change-send-${c.id}`} size="sm" disabled={busy || !domain.trim()} onClick={send} className="h-9 bg-amber-400 hover:bg-amber-300 text-amber-950 font-semibold">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Trocar domínio"}
        </Button>
      </div>
      {ch && (
        <div data-testid={`domain-change-status-${c.id}`} className={`rounded-lg border p-2.5 text-xs ${cls}`}>
          <p className="font-semibold">{label}: {ch.domain}</p>
          <p className="text-[10px] opacity-70">Pedido {dayjs(ch.requested_at).format("DD/MM HH:mm")}{ch.finished_at ? ` · resposta ${dayjs(ch.finished_at).format("DD/MM HH:mm")}` : ""}</p>
          {ch.detail && <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[10px] opacity-90">{ch.detail}</pre>}
          {ch.status === "pending" && <p className="mt-1 text-[10px] opacity-70">VPS instaladas antes de hoje recebem essa função na atualização automática das 4h.</p>}
        </div>
      )}
    </div>
  );
}
