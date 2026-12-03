import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

// Self-hosted only: set a password for an attendant (admin) or for yourself (target omitted).
export function PasswordDialog({ open, onOpenChange, target }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (pw.length < 8) return toast.error("A senha deve ter no mínimo 8 caracteres");
    setBusy(true);
    try {
      await api.post(target ? `/admin/users/${target.id}/password` : "/auth/password", { password: pw });
      toast.success(target ? `Senha de ${target.name || target.email} definida` : "Senha alterada");
      setPw(""); onOpenChange(false);
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível salvar"); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="password-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-sm">
        <DialogHeader>
          <DialogTitle>{target ? "Definir senha" : "Trocar minha senha"}</DialogTitle>
          <DialogDescription className="text-slate-400 text-xs">{target ? `Nova senha para ${target.name || target.email}. Avise a pessoa.` : "Mínimo de 8 caracteres."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <Input data-testid="password-dialog-input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)}
            placeholder="Nova senha" className="h-11 bg-[#1A2130] border-white/[0.08]" />
          <Button data-testid="password-dialog-save" type="submit" disabled={busy} className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar senha"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
