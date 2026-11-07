import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export function LinkFormDialog({ link, onClose, onSaved }) {
  const [form, setForm] = useState({ name: "", url: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (link) setForm({ name: link.name || "", url: link.url || "" }); }, [link]);

  const save = async () => {
    if (!form.name.trim() || !form.url.trim()) return toast.error("Preencha o nome e o link");
    setSaving(true);
    try {
      const r = link?.id ? await api.put(`/links/${link.id}`, form) : await api.post("/links", form);
      toast.success(link?.id ? "Link atualizado" : "Link adicionado");
      onSaved(r.data); onClose();
    } catch (e) {
      toast.error(e.response?.status === 422 ? "Link inválido" : "Não foi possível salvar");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={!!link} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="link-form-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader><DialogTitle>{link?.id ? "Editar link" : "Novo link"}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs text-slate-400">Nome *</Label>
            <Input data-testid="link-input-name" value={form.name} maxLength={80} placeholder="Ex.: Painel do servidor"
              onChange={(e) => setForm({ ...form, name: e.target.value })} className="bg-[#0A0D14] border-white/[0.08]" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs text-slate-400">Link do site *</Label>
            <Input data-testid="link-input-url" value={form.url} placeholder="https://..."
              onChange={(e) => setForm({ ...form, url: e.target.value })} className="bg-[#0A0D14] border-white/[0.08]" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="bg-transparent border-white/[0.12]">Cancelar</Button>
          <Button data-testid="link-save-btn" disabled={saving} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {saving ? "Verificando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
