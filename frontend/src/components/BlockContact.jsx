import { useState } from "react";
import { Ban, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Confirm } from "@/components/gestao/shared";

// "Bloquear número" in the chat menu: blocks the customer on the store's WhatsApp (nothing is sent to them while blocked).
export function BlockMenuItem({ conv, onDone }) {
  const [ask, setAsk] = useState(false);
  if (conv.is_group) return null;
  const blocked = !!conv.wa_blocked;
  const run = async () => {
    try {
      await api.post(`/conversations/${conv.id}/block`, { block: !blocked });
      toast.success(blocked ? "Número desbloqueado" : "Número bloqueado");
      onDone?.();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível alterar o bloqueio"); }
    setAsk(false);
  };
  return (
    <>
      <DropdownMenuItem data-testid="chat-block-btn" onSelect={(e) => { e.preventDefault(); setAsk(true); }} className={blocked ? "" : "text-rose-300 focus:text-rose-200"}>
        <Ban className="h-4 w-4 mr-2" /> {blocked ? "Desbloquear número" : "Bloquear número"}
      </DropdownMenuItem>
      <Confirm open={ask} onOpenChange={setAsk} confirmLabel={blocked ? "Desbloquear" : "Bloquear"} onConfirm={run}
        title={blocked ? `Desbloquear ${conv.customer_name}?` : `Bloquear ${conv.customer_name}?`}
        description={blocked ? "O número volta a poder falar com você e a receber mensagens, cobranças e lembretes."
          : "O número é bloqueado no seu WhatsApp: ele não consegue mais te mandar mensagens nem ligar, e o sistema não envia nada para ele (nem cobranças ou lembretes). Dá para desbloquear depois."} />
    </>
  );
}

export function BlockedBanner({ conv }) {
  if (!conv.wa_blocked) return null;
  return (
    <div data-testid="chat-blocked-banner" className="px-4 py-2 border-b border-rose-500/20 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2">
      <Ban className="h-3.5 w-3.5 shrink-0" />
      <p className="flex-1">Número bloqueado{conv.wa_blocked_by ? ` por ${conv.wa_blocked_by}` : ""}. Ele não consegue mais falar com você (mensagens e ligações são barradas) e nada é enviado para ele. Para desbloquear, use o menu ⋮ da conversa.
        {conv.wa_block_synced === false && " (O WhatsApp estava desconectado: o bloqueio será aplicado assim que ele reconectar.)"}</p>
    </div>
  );
}

// "Mover para Novos clientes" in the chat menu; resolving the chat also takes it out.
export function NewClientMenuItem({ conv, onDone }) {
  if (conv.is_group) return null;
  const on = !!conv.new_client;
  const run = async () => {
    try {
      await api.post(`/conversations/${conv.id}/new-client`, { on: !on });
      toast.success(on ? "Retirado de Novos clientes" : "Movido para Novos clientes");
      onDone?.();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível alterar"); }
  };
  return (
    <DropdownMenuItem data-testid="chat-new-client-btn" onSelect={run} className="text-sky-300 focus:text-sky-200">
      <Sparkles className="h-4 w-4 mr-2" /> {on ? "Tirar de Novos clientes" : "Mover para Novos clientes"}
    </DropdownMenuItem>
  );
}
