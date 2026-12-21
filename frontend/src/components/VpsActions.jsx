import { useState } from "react";
import dayjs from "dayjs";
import { toast } from "sonner";
import { Download, Loader2, RotateCw, Wrench } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";

const LABEL = { restart: "Reiniciar", reinstall: "Reinstalar", update: "Atualizar" };
const STATUS = {
  pending: ["Aguardando a VPS (até 5 minutos)", "text-amber-300 border-amber-500/30 bg-amber-500/[0.06]"],
  applying: ["A VPS está fazendo", "text-amber-300 border-amber-500/30 bg-amber-500/[0.06]"],
  done: ["Feito", "text-emerald-300 border-emerald-500/30 bg-emerald-500/[0.06]"],
  failed: ["Não deu certo", "text-rose-300 border-rose-500/30 bg-rose-500/[0.06]"],
};

// Restart or re-run the installation on the client's VPS from the panel; it picks the order up on its 5-minute check.
export function VpsActions({ c, onChanged }) {
  const [busy, setBusy] = useState(null);
  const cmd = c.command;
  const ask = async (action) => {
    const msg = { restart: `Reiniciar o sistema de ${c.name}? Fica fora do ar por 1 ou 2 minutos.`,
      update: `Atualizar agora o sistema de ${c.name} para a versão mais nova? Fica fora do ar por alguns minutos.`,
      reinstall: `Mandar a VPS de ${c.name} refazer a instalação? Os dados continuam salvos.` }[action];
    if (!window.confirm(msg)) return;
    setBusy(action);
    try { await api.post(`/releases/admin/codes/${c.id}/action`, { action }); toast.success("Pedido enviado. A VPS faz em até 5 minutos."); onChanged?.(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível enviar o pedido"); } finally { setBusy(null); }
  };
  const [label, cls] = STATUS[cmd?.status] || [];
  return (
    <div data-testid={`vps-actions-${c.id}`} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button data-testid={`vps-update-${c.id}`} size="sm" variant="outline" disabled={!!busy} onClick={() => ask("update")} className="h-8 bg-transparent border-emerald-400/40 text-emerald-200 text-xs">
          {busy === "update" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1.5" />} Atualizar agora
        </Button>
        <Button data-testid={`vps-restart-${c.id}`} size="sm" variant="outline" disabled={!!busy} onClick={() => ask("restart")} className="h-8 bg-transparent border-white/[0.12] text-xs">
          {busy === "restart" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCw className="h-3.5 w-3.5 mr-1.5" />} Reiniciar sistema
        </Button>
        <Button data-testid={`vps-reinstall-${c.id}`} size="sm" variant="outline" disabled={!!busy} onClick={() => ask("reinstall")} className="h-8 bg-transparent border-amber-400/40 text-amber-200 text-xs">
          {busy === "reinstall" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wrench className="h-3.5 w-3.5 mr-1.5" />} Tentar instalar de novo
        </Button>
      </div>
      {cmd && (
        <div data-testid={`vps-action-status-${c.id}`} className={`rounded-lg border p-2.5 text-xs ${cls}`}>
          <p className="font-semibold">{LABEL[cmd.action]}: {label}</p>
          <p className="text-[10px] opacity-70">Pedido {dayjs(cmd.requested_at).format("DD/MM HH:mm")}{cmd.finished_at ? ` · resposta ${dayjs(cmd.finished_at).format("DD/MM HH:mm")}` : ""}</p>
          {cmd.detail && <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[10px] opacity-90">{cmd.detail}</pre>}
          {cmd.status === "pending" && <p className="mt-1 text-[10px] opacity-70">Só funciona se a instalação passou da etapa "Ativando a atualização automática". VPS antigas recebem essa função na atualização das 4h. Um pedido novo substitui este.</p>}
        </div>
      )}
    </div>
  );
}
