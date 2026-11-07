import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const SERVER_FIELDS = [
  { key: "name", label: "Nome do servidor", placeholder: "Ex.: Servidor Alpha" },
  { key: "panel_url", label: "Link do Painel", placeholder: "https://painel..." },
  { key: "login", label: "Login", placeholder: "Usuário do painel" },
  { key: "password", label: "Senha", placeholder: "Senha do painel" },
  { key: "dns1", label: "DNS 1", placeholder: "http://dns1..." },
  { key: "dns2", label: "DNS 2", placeholder: "http://dns2..." },
  { key: "apk_url", label: "Link do APK", placeholder: "https://..." },
  { key: "ntdown", label: "Ntdown", placeholder: "Código Ntdown" },
  { key: "downloader", label: "Downloader", placeholder: "Código Downloader" },
];
const EMPTY = Object.fromEntries(SERVER_FIELDS.map((f) => [f.key, ""]));

export function ServerFormDialog({ server, onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (server) setForm({ ...EMPTY, ...Object.fromEntries(SERVER_FIELDS.map((f) => [f.key, server[f.key] || ""])) }); }, [server]);

  const save = async () => {
    if (!form.name.trim()) return toast.error("Informe o nome do servidor");
    setSaving(true);
    try {
      if (server?.id) await api.put(`/servers/${server.id}`, form);
      else await api.post("/servers", form);
      toast.success(server?.id ? "Servidor atualizado" : "Servidor criado");
      onSaved(); onClose();
    } catch { toast.error("Não foi possível salvar o servidor"); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={!!server} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="server-form-dialog" className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{server?.id ? "Editar servidor" : "Novo servidor"}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          {SERVER_FIELDS.map((f) => (
            <div key={f.key} className="grid gap-1.5">
              <Label className="text-xs text-slate-400">{f.label}{f.key === "name" && " *"}</Label>
              <Input data-testid={`server-input-${f.key}`} value={form[f.key]} placeholder={f.placeholder}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className="bg-[#0A0D14] border-white/[0.08]" />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="bg-transparent border-white/[0.12]">Cancelar</Button>
          <Button data-testid="server-save-btn" disabled={saving} onClick={save} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
