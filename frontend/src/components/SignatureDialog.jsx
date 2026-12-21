import { useEffect, useRef, useState } from "react";
import { api, photoUrl } from "@/lib/api";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export function SignatureDialog({ open, onOpenChange }) {
  const { user, setUser } = useAuth();
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef(null);
  const sendPhoto = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setPhotoBusy(true);
    const form = new FormData(); form.append("file", f);
    try { setUser((await api.post("/me/photo", form)).data); toast.success("Foto de perfil atualizada"); }
    catch (err) { toast.error(err.response?.data?.detail || "Não foi possível enviar a foto"); } finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => {
    setPhotoBusy(true);
    try { setUser((await api.delete("/me/photo")).data); toast.success("Foto removida"); }
    catch { toast.error("Não foi possível remover"); } finally { setPhotoBusy(false); }
  };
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
          <DialogTitle>Meu perfil</DialogTitle>
          <DialogDescription className="text-slate-400">Sua foto aparece para a equipe no sistema. O nome é o que o cliente vê no início de cada mensagem sua.</DialogDescription>
        </DialogHeader>
        <div data-testid="profile-photo-box" className="flex items-center gap-4">
          <button type="button" data-testid="profile-photo-pick" onClick={() => fileRef.current?.click()} disabled={photoBusy} title="Trocar foto"
            className="relative rounded-full group">
            <Avatar className="h-20 w-20 ring-2 ring-emerald-500/30">
              <AvatarImage data-testid="profile-photo-img" src={photoUrl(user?.picture)} className="object-cover" />
              <AvatarFallback className="bg-emerald-500/20 text-emerald-300 text-lg">{(user?.name || user?.email || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="absolute inset-0 rounded-full bg-black/50 grid place-items-center opacity-0 group-hover:opacity-100 transition-opacity">
              {photoBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
            </span>
          </button>
          <div className="space-y-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" data-testid="profile-photo-input" onChange={sendPhoto} />
            <Button data-testid="profile-photo-upload-btn" size="sm" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
              {photoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Camera className="h-3.5 w-3.5 mr-1.5" />} {user?.has_photo ? "Trocar foto" : "Colocar foto"}
            </Button>
            {user?.has_photo && <Button data-testid="profile-photo-remove-btn" size="sm" variant="ghost" disabled={photoBusy} onClick={removePhoto} className="h-8 text-rose-300 hover:text-rose-200 block">
              <Trash2 className="h-3.5 w-3.5 mr-1.5 inline" /> Remover</Button>}
          </div>
        </div>
        <p className="text-xs text-slate-300 -mb-1">Nome no WhatsApp</p>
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
