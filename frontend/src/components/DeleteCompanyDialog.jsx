import { useState } from "react";
import { Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

// Permanent deletion of a subscriber: the owner types the company name to confirm.
export function DeleteCompanyButton({ company, onDone }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = name.trim().toLowerCase() === (company.company || "").trim().toLowerCase();
  const run = async () => {
    setBusy(true);
    try {
      await api.post(`/admin/companies/${company.id}/delete`, { confirm: name });
      toast.success(`${company.company} foi excluída`);
      setOpen(false);
      onDone();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Não foi possível excluir");
    } finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" data-testid={`company-delete-${company.id}`} onClick={() => { setName(""); setOpen(true); }} title="Excluir empresa"
        className="h-8 w-8 grid place-items-center rounded-md border border-rose-500/40 text-rose-300 hover:bg-rose-500/10"><Trash2 className="h-3.5 w-3.5" /></button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="company-delete-dialog" className="bg-[#111622] border-white/[0.1] text-slate-100">
          <DialogHeader>
            <DialogTitle>Excluir {company.company} para sempre?</DialogTitle>
            <DialogDescription className="text-slate-400">
              A assinatura no Mercado Pago é cancelada, o WhatsApp da empresa é desconectado e todos os dados dela (conversas, clientes, Gestão, equipe e configurações) são apagados. Não dá para desfazer.
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-slate-400">Digite <strong className="text-slate-200">{company.company}</strong> para confirmar:</p>
          <Input data-testid="company-delete-confirm-input" value={name} onChange={(e) => setName(e.target.value)} className="bg-[#0A0D14] border-white/[0.1]" />
          <DialogFooter>
            <Button variant="ghost" data-testid="company-delete-cancel" onClick={() => setOpen(false)}>Voltar</Button>
            <Button data-testid="company-delete-confirm" disabled={!ok || busy} onClick={run} className="bg-rose-600 hover:bg-rose-500 text-white">
              {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Trash2 className="h-4 w-4 mr-2" />} Excluir de vez
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
