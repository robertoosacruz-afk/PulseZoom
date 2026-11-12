import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

// Fix the text of a sent message; WhatsApp shows it as "Editada" to the customer.
export const EditMessageDialog = ({ message, onOpenChange, onDone }) => {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (message) setText(message.text || ""); }, [message]);

  const media = !!message?.attachment;
  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/messages/${message.id}`, { text });
      toast.success("Mensagem editada");
      onOpenChange(false);
      onDone?.();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível editar"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={!!message} onOpenChange={onOpenChange}>
      <DialogContent data-testid="edit-message-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>{message?.attachment ? "Editar legenda" : "Editar mensagem"}</DialogTitle>
          <DialogDescription className="text-slate-400">O WhatsApp permite editar até 15 minutos depois do envio.</DialogDescription>
        </DialogHeader>
        <Textarea data-testid="edit-message-input" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4096} autoFocus
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && (media || text.trim())) { e.preventDefault(); save(); } }}
          placeholder={media ? "Legenda (pode deixar vazio)" : ""}
          className="resize-none bg-[#111622] border-white/[0.08] text-sm" />
        <Button data-testid="edit-message-save" disabled={saving || (!media && !text.trim()) || text.trim() === (message?.text || "")} onClick={save}
          className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />} Salvar
        </Button>
      </DialogContent>
    </Dialog>
  );
};
