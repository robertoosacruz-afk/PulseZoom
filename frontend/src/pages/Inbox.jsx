import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import ConversationList from "@/components/ConversationList";
import ChatWorkspace from "@/components/ChatWorkspace";
import { api } from "@/lib/api";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export default function Inbox() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState(() => location.state?.open || new URLSearchParams(location.search).get("c") || null); // ?c= from phone notifications
  useEffect(() => { // apply once, then clear: closing a photo goes back in history and must not reopen an older chat
    if (!location.state?.open) return;
    setActiveId(location.state.open);
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const [refreshKey, setRefreshKey] = useState(0);
  const [simOpen, setSimOpen] = useState(false);
  const [sim, setSim] = useState({ customer_name: "", customer_phone: "", text: "" });

  const refresh = () => setRefreshKey((k) => k + 1);

  const simulate = async () => {
    if (!sim.text) return toast.error("Digite a mensagem recebida");
    let r;
    try {
      r = await api.post("/conversations/simulate", { ...sim, conversation_id: sim.customer_name ? undefined : activeId || undefined });
    } catch (e) {
      return toast.error(e.response?.data?.detail || "Falha ao simular");
    }
    setSimOpen(false);
    setSim({ customer_name: "", customer_phone: "", text: "" });
    toast.success(r.data.assigned_to_name ? `Mensagem recebida · atribuída a ${r.data.assigned_to_name}` : "Mensagem simulada recebida");
    if (r.data.auto_reply) toast("Fora do horário: resposta automática enviada");
    setActiveId(r.data.conversation_id);
    refresh();
  };

  return (
    <div className="h-full flex overflow-hidden">
      <ConversationList activeId={activeId} onSelect={setActiveId} refreshKey={refreshKey} onSimulate={() => setSimOpen(true)} />
      <ChatWorkspace conversationId={activeId} onChange={refresh} onBack={() => setActiveId(null)} onOpen={(id) => { setActiveId(id); refresh(); }} />

      <Dialog open={simOpen} onOpenChange={setSimOpen}>
        <DialogContent className="bg-[#111622] border-white/[0.08] text-slate-100">
          <DialogHeader><DialogTitle>Simular mensagem recebida</DialogTitle></DialogHeader>
          <p className="text-xs text-slate-400 -mt-2">Útil para testar o fluxo enquanto o bridge do WhatsApp não está conectado.</p>
          <div className="space-y-3">
            <div>
              <Label>Nome do cliente {activeId ? "(deixe vazio para usar a conversa aberta)" : ""}</Label>
              <Input data-testid="sim-name" value={sim.customer_name} onChange={(e) => setSim({ ...sim, customer_name: e.target.value })}
                placeholder="ex: Marina Souza" className="bg-[#1A2130] border-white/[0.08] mt-1" />
            </div>
            <div>
              <Label>Telefone</Label>
              <Input data-testid="sim-phone" value={sim.customer_phone} onChange={(e) => setSim({ ...sim, customer_phone: e.target.value })}
                placeholder="+55 11 99999-9999" className="bg-[#1A2130] border-white/[0.08] mt-1" />
            </div>
            <div>
              <Label>Mensagem</Label>
              <Textarea data-testid="sim-text" value={sim.text} onChange={(e) => setSim({ ...sim, text: e.target.value })}
                rows={3} placeholder="Digite a mensagem do cliente" className="bg-[#1A2130] border-white/[0.08] mt-1" />
            </div>
          </div>
          <DialogFooter>
            <Button data-testid="sim-send" onClick={simulate} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950">Simular</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
