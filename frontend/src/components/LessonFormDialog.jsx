import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { prepareUpload } from "@/lib/chunkedUpload";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { RichTextEditor } from "@/components/RichTextEditor";
import { FileText, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";

const EMPTY = { title: "", video_url: "", content: "", pdf_url: "", pdf_file: null };

const PdfField = ({ form, set, uploading, onFile }) => (
  <div className="space-y-2">
    <Label>Material em PDF</Label>
    {form.pdf_file ? (
      <div data-testid="lesson-form-pdf-file" className="flex items-center gap-2 rounded-md border border-white/[0.08] px-3 py-2 text-sm">
        <FileText className="h-4 w-4 text-rose-300" /><span className="flex-1 truncate">{form.pdf_file.filename}</span>
        <button type="button" data-testid="lesson-form-pdf-remove" onClick={() => set({ pdf_file: null })} className="text-slate-400 hover:text-rose-300"><X className="h-4 w-4" /></button>
      </div>
    ) : (
      <label className="flex items-center justify-center gap-2 rounded-md border border-dashed border-white/[0.15] px-3 py-3 text-sm text-slate-300 cursor-pointer hover:bg-white/[0.03]">
        {uploading !== null ? <><Loader2 className="h-4 w-4 animate-spin" /> Enviando… {uploading}%</> : <><Upload className="h-4 w-4" /> Enviar arquivo PDF</>}
        <input data-testid="lesson-form-pdf-input" type="file" accept="application/pdf,.pdf" className="hidden" disabled={uploading !== null}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
      </label>
    )}
    <Input data-testid="lesson-form-pdf-url" value={form.pdf_url} onChange={(e) => set({ pdf_url: e.target.value })} disabled={!!form.pdf_file}
      placeholder="…ou cole o link de um PDF" className="bg-[#111622] border-white/[0.08]" />
  </div>
);

// Create / edit a lesson: title, video link, rich text and PDF (file or link).
export const LessonFormDialog = ({ open, lesson, onOpenChange, onSaved }) => {
  const [form, setForm] = useState(EMPTY);
  const [uploading, setUploading] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setForm(lesson ? { ...EMPTY, ...lesson, video_url: lesson.video_url || "", pdf_url: lesson.pdf_url || "" } : EMPTY); }, [open, lesson]);
  const set = (p) => setForm((f) => ({ ...f, ...p }));

  const uploadPdf = async (file) => {
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return toast.error("Escolha um arquivo PDF");
    setUploading(0);
    try {
      const fields = await prepareUpload(file, setUploading);
      const fd = new FormData();
      if (fields.file) fd.append("file", fields.file); else fd.append("upload_id", fields.upload_id);
      const r = await api.post("/lessons/pdf", fd);
      set({ pdf_file: r.data, pdf_url: "" });
    } catch (e) { toast.error(e.response?.data?.detail || "Falha ao enviar o PDF"); }
    finally { setUploading(null); }
  };

  const save = async () => {
    setSaving(true);
    const body = { title: form.title, video_url: form.video_url || null, content: form.content, pdf_url: form.pdf_file ? null : form.pdf_url || null, pdf_file: form.pdf_file };
    try {
      const r = lesson ? await api.put(`/lessons/${lesson.id}`, body) : await api.post("/lessons", body);
      toast.success("Aula salva");
      onSaved(r.data);
      onOpenChange(false);
    } catch (e) {
      const d = e.response?.data?.detail;
      toast.error(Array.isArray(d) ? d[0]?.msg?.replace("Value error, ", "") : d || "Não foi possível salvar");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="lesson-form" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{lesson ? "Editar aula" : "Nova aula"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5"><Label>Título</Label>
            <Input data-testid="lesson-form-title" value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Ex.: Como cadastrar um cliente" className="bg-[#111622] border-white/[0.08]" /></div>
          <div className="space-y-1.5"><Label>Link do vídeo</Label>
            <Input data-testid="lesson-form-video" value={form.video_url} onChange={(e) => set({ video_url: e.target.value })} placeholder="YouTube, Vimeo, Google Drive ou link .mp4" className="bg-[#111622] border-white/[0.08]" /></div>
          <div className="space-y-1.5"><Label>Explicação / resumo</Label><RichTextEditor value={form.content} onChange={(content) => set({ content })} /></div>
          <PdfField form={form} set={set} uploading={uploading} onFile={uploadPdf} />
          <Button data-testid="lesson-form-save" onClick={save} disabled={saving || uploading !== null || !form.title.trim()}
            className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">{saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}Salvar aula</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
