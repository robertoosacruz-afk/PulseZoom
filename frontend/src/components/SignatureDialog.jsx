import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export function SignatureDialog({ open, onOpenChange }) {
  const { user, setUser } = useAuth();
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setValue(user?.signature_name || ""); }, [open, user]);

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.put("/me/signature", { signature_name: value });
      setUser(r.data);
      toast.success("Nome da assinatura atualizado");
      onOpenChange(false);
    } catch { toast.error("Não foi possível salvar"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="signature-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-sm">
        <DialogHeader>
          <DialogTitle>Nome no WhatsApp</DialogTitle>
          <DialogDescription className="text-slate-400">É o nome que o cliente vê no início de cada mensagem sua.</DialogDescription>
        </DialogHeader>
        <Input data-testid="signature-input" value={value} maxLength={40} onChange={(e) => setValue(e.target.value)}
          placeholder="Seu primeiro nome" className="bg-[#0A0D14] border-white/[0.08]" />
        <p data-testid="signature-preview" className="text-xs text-slate-400">
          O cliente verá: <b className="text-slate-200">*{value.trim() || (user?.name || "").split(" ")[0] || "Atendente"} | PulseZoom:*</b>
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="bg-transparent border-white/[0.12]">Cancelar</Button>
          <Button data-testid="signature-save-btn" disabled={saving} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
