import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function PendingNoteDialog({ open, onClose, onConfirm }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setNote(""); }, [open]);
  const valid = note.trim().length >= 3;
  const submit = async () => { setSaving(true); try { await onConfirm(note.trim()); } finally { setSaving(false); } };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="pending-note-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100">
        <DialogHeader>
          <DialogTitle>Marcar como pendência</DialogTitle>
          <DialogDescription className="text-slate-400">Descreva o que ainda falta resolver. A anotação fica visível para a equipe.</DialogDescription>
        </DialogHeader>
        <Textarea data-testid="pending-note-input" value={note} onChange={(e) => setNote(e.target.value)} rows={4} autoFocus
          placeholder="Ex.: aguardando liberação do servidor para ativar o cliente" className="bg-[#0A0D14] border-white/[0.08]" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="bg-transparent border-white/[0.12]">Cancelar</Button>
          <Button data-testid="pending-note-confirm" disabled={!valid || saving} onClick={submit} className="bg-orange-500 hover:bg-orange-400 text-orange-950 font-semibold">Marcar pendência</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
