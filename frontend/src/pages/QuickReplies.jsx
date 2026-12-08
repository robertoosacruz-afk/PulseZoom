import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Plus, Trash2, Zap, Search, Pencil } from "lucide-react";
import { toast } from "sonner";
import { QuickFileField, QuickFileBadge } from "@/components/QuickFile";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";

export default function QuickReplies() {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const EMPTY = { shortcut: "", title: "", content: "", category: "Geral", attachments: [] };
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);

  const load = async () => {
    const r = await api.get("/quick-replies");
    setItems(r.data);
  };
  useEffect(() => { load(); }, []);

  const openNew = () => { setEditingId(null); setForm(EMPTY); setOpen(true); };
  const openEdit = (q) => { setEditingId(q.id); setForm({ shortcut: q.shortcut, title: q.title, content: q.content, category: q.category || "Geral", attachments: q.attachments || [] }); setOpen(true); };
  const create = async () => {
    if (!form.shortcut || !form.content) return toast.error("Preencha o atalho e o conteúdo.");
    try {
      const { attachments, ...rest } = form;
      const body = { ...rest, attachment_file_ids: attachments.map((a) => a.file_id) };
      if (editingId) await api.put(`/quick-replies/${editingId}`, body);
      else await api.post("/quick-replies", body);
    } catch { return toast.error("Não foi possível salvar"); }
    setForm(EMPTY); setEditingId(null);
    setOpen(false);
    toast.success(editingId ? "Resposta rápida atualizada" : "Resposta rápida criada");
    load();
  };
  const remove = async (id) => {
    await api.delete(`/quick-replies/${id}`);
    toast("Resposta removida");
    load();
  };

  const filtered = items.filter((i) =>
    (i.shortcut + i.title + i.content + i.category).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 sm:px-10 py-10">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Biblioteca</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Respostas rápidas</h1>
            <p className="text-sm text-slate-400 mt-2">Modelos com atalhos como <code className="text-emerald-300">/saudacao</code>, <code className="text-emerald-300">/pix</code> para enviar com um clique.</p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild onClick={(e) => { e.preventDefault(); openNew(); }}>
              <Button data-testid="new-quick-reply-btn" className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
                <Plus className="h-4 w-4 mr-2" /> Nova resposta rápida
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-[#111622] border-white/[0.08] text-slate-100">
              <DialogHeader><DialogTitle>{editingId ? "Editar resposta rápida" : "Nova resposta rápida"}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div>
                  <Label>Atalho (sem barra)</Label>
                  <Input data-testid="qr-shortcut" value={form.shortcut} onChange={(e) => setForm({ ...form, shortcut: e.target.value.replace(/^\//, "") })}
                    placeholder="ex: saudacao" className="bg-[#1A2130] border-white/[0.08] mt-1" />
                </div>
                <div>
                  <Label>Título</Label>
                  <Input data-testid="qr-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="ex: Saudação" className="bg-[#1A2130] border-white/[0.08] mt-1" />
                </div>
                <div>
                  <Label>Categoria</Label>
                  <Input data-testid="qr-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="bg-[#1A2130] border-white/[0.08] mt-1" />
                </div>
                <div>
                  <Label>Mensagem</Label>
                  <Textarea data-testid="qr-content" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })}
                    rows={4} placeholder="Texto que será enviado (vira a legenda quando houver arquivo)" className="bg-[#1A2130] border-white/[0.08] mt-1" />
                </div>
                <QuickFileField value={form.attachments} onChange={(attachments) => setForm({ ...form, attachments })} />
              </div>
              <DialogFooter>
                <Button data-testid="qr-save" onClick={create} className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400">Salvar</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <div className="mt-6 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input data-testid="qr-search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar modelo…" className="pl-9 bg-[#111622] border-white/[0.08]" />
        </div>

        <div className="mt-6 grid md:grid-cols-2 gap-4">
          {filtered.map((q) => (
            <div key={q.id} data-testid={`qr-card-${q.shortcut}`}
              className="bg-[#111622]/90 border border-white/[0.08] rounded-xl p-5 hover:border-white/[0.14] transition-colors">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-emerald-400" />
                    <span className="font-mono text-xs px-2 py-0.5 bg-emerald-950/40 border border-emerald-800/50 text-emerald-300 rounded">/{q.shortcut}</span>
                    <span className="text-[10px] uppercase tracking-wider text-slate-500">{q.category}</span>
                  </div>
                  <p className="text-sm font-semibold mt-2">{q.title}</p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">{q.content}</p>
                  {q.attachments?.length > 0 && (
                    <div data-testid={`qr-attachments-${q.shortcut}`} className="mt-2 flex flex-wrap gap-1.5">
                      {q.attachments.map((a, i) => <QuickFileBadge key={a.file_id} a={a} testId={`qr-attachment-${q.shortcut}-${i}`} />)}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0">
                <Button data-testid={`qr-edit-${q.shortcut}`} variant="ghost" size="icon" title="Editar"
                  onClick={() => openEdit(q)} className="text-slate-500 hover:text-emerald-300 hover:bg-emerald-500/10">
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button data-testid={`qr-delete-${q.shortcut}`} variant="ghost" size="icon"
                  onClick={() => remove(q.id)} className="text-slate-500 hover:text-rose-400 hover:bg-rose-500/10">
                  <Trash2 className="h-4 w-4" />
                </Button>
                </div>
              </div>
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="col-span-full text-center text-slate-500 text-sm py-10">
              Nenhuma resposta rápida encontrada.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
