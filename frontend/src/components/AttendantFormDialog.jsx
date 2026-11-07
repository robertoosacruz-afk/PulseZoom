import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

const ROLES = [["member", "Atendente", "Atende conversas e clientes"], ["admin", "Administrador", "Também aprova e gerencia a equipe"]];

export function AttendantFormDialog({ open, onOpenChange, user, onSaved }) {
  const editing = !!user;
  const [form, setForm] = useState({ name: "", email: "", role: "member", signature_name: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setForm(user ? { name: user.name || "", email: user.email, role: user.role, signature_name: user.signature_name || "" } : { name: "", email: "", role: "member", signature_name: "" }); }, [open, user]);

  const save = async () => {
    if (form.name.trim().length < 2) return toast.error("Informe o nome completo");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) return toast.error("E-mail inválido");
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/admin/users/${user.id}`, { name: form.name, signature_name: form.signature_name });
        if (form.role !== user.role) await api.post(`/admin/users/${user.id}/role`, { role: form.role });
        toast.success("Cadastro atualizado");
      } else {
        await api.post("/admin/users", { name: form.name, role: form.role, email: form.email.trim().toLowerCase() });
        toast.success("Atendente cadastrado e já liberado");
      }
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Verifique os campos");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="attendant-form-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader><DialogTitle>{editing ? "Editar atendente" : "Cadastrar atendente"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label className="text-xs text-slate-400">Nome completo</Label>
            <Input data-testid="attendant-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 bg-[#1A2130] border-white/[0.08]" /></div>
          <div><Label className="text-xs text-slate-400">E-mail</Label>
            <Input data-testid="attendant-email" type="email" value={form.email} disabled={editing} onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="nome@empresa.com" className="mt-1 bg-[#1A2130] border-white/[0.08]" /></div>
          {editing && (
            <div><Label className="text-xs text-slate-400">Nome no WhatsApp (o cliente vê no início das mensagens)</Label>
              <Input data-testid="attendant-signature" value={form.signature_name} maxLength={40} onChange={(e) => setForm({ ...form, signature_name: e.target.value })}
                placeholder={(form.name || "").split(" ")[0] || "Primeiro nome"} className="mt-1 bg-[#1A2130] border-white/[0.08]" /></div>
          )}
          <div><Label className="text-xs text-slate-400">Perfil</Label>
            <RadioGroup value={form.role} onValueChange={(role) => setForm({ ...form, role })} className="grid grid-cols-2 gap-2 mt-1.5">
              {ROLES.map(([v, label, hint]) => (
                <Label key={v} htmlFor={`attendant-role-${v}`} className={`flex gap-2 items-start rounded-lg border p-3 cursor-pointer ${form.role === v ? "border-emerald-500/50 bg-emerald-500/10" : "border-white/[0.08]"}`}>
                  <RadioGroupItem id={`attendant-role-${v}`} value={v} data-testid={`attendant-role-${v}`} className="mt-0.5" />
                  <span><span className="block text-sm">{label}</span><span className="block text-[11px] text-slate-400 font-normal">{hint}</span></span>
                </Label>
              ))}
            </RadioGroup>
          </div>
          <div data-testid="attendant-password-info" className="flex gap-2 rounded-lg bg-[#0A0D14]/70 border border-white/[0.06] p-3 text-xs text-slate-400 leading-relaxed">
            <KeyRound className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <span><b className="text-slate-200">Senha:</b> por segurança, o próprio atendente cria a senha no primeiro acesso, clicando em “Criar conta” na tela de login com este mesmo e-mail. Se esquecer, ele usa “Esqueci a senha” na tela de login.</span>
          </div>
        </div>
        <DialogFooter>
          <Button data-testid="attendant-save-btn" onClick={save} disabled={saving} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} {editing ? "Salvar" : "Cadastrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
