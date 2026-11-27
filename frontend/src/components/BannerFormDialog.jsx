import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { prepareUpload } from "@/lib/chunkedUpload";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ImagePlus, Loader2, Wand2 } from "lucide-react";
import { ImageEditor, CROPPABLE } from "@/components/ImageEditor";
import { toast } from "sonner";

export const BannerFormDialog = ({ open, onOpenChange, onSaved }) => {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);
  useEffect(() => { if (!open) { setTitle(""); setFile(null); } }, [open]);

  const save = async () => {
    setSaving(true);
    try {
      const fields = await prepareUpload(file);
      const form = new FormData();
      if (fields.file) form.append("file", fields.file);
      else form.append("upload_id", fields.upload_id);
      form.append("title", title.trim());
      await api.post("/banners", form);
      toast.success("Banner adicionado");
      onOpenChange(false);
      onSaved();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar o banner"); }
    finally { setSaving(false); }
  };

  return (
    <>
    {editing && <ImageEditor files={[file]} withCaption={false} onCancel={() => setEditing(false)} onSend={([r]) => { setEditing(false); setFile(r.file); }} />}
    <Dialog open={open && !editing} onOpenChange={(o) => !editing && onOpenChange(o)}>
      <DialogContent data-testid="banner-form-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>Novo banner</DialogTitle>
          <DialogDescription className="text-slate-400">Imagem PNG, JPG, WEBP ou GIF (até 30 MB).</DialogDescription>
        </DialogHeader>
        <Input data-testid="banner-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título (ex. Promoção de junho)"
          maxLength={150} className="bg-[#111622] border-white/[0.08]" />
        <label data-testid="banner-file-drop" className="block cursor-pointer rounded-xl border border-dashed border-white/[0.12] hover:border-emerald-500/50 transition-colors overflow-hidden">
          <input data-testid="banner-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] || null)} />
          {preview ? <img src={preview} alt="Prévia" className="w-full max-h-64 object-contain bg-black/30" />
            : <span className="flex flex-col items-center gap-2 py-10 text-sm text-slate-400"><ImagePlus className="h-6 w-6" /> Escolher imagem</span>}
        </label>
        {file && CROPPABLE.includes(file.type) && (
          <Button data-testid="banner-edit-image-btn" type="button" variant="outline" onClick={() => setEditing(true)}
            className="w-full bg-transparent border-white/[0.08]"><Wand2 className="h-4 w-4 mr-1.5" /> Editar imagem (texto, emojis, desenho, recorte)</Button>
        )}
        <Button data-testid="banner-save-btn" disabled={!file || saving} onClick={save} className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
          {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />} Salvar banner
        </Button>
      </DialogContent>
    </Dialog>
    </>
  );
};
