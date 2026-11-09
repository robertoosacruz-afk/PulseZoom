import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { GraduationCap, Pencil, Plus, Trash2, ArrowLeft, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { LessonView } from "@/components/LessonView";
import { LessonFormDialog } from "@/components/LessonFormDialog";

const LessonItem = ({ l, i, active, onOpen }) => (
  <button data-testid={`lesson-item-${l.id}`} onClick={() => onOpen(l)}
    className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${active ? "bg-emerald-500/10 border border-emerald-500/30" : "border border-transparent hover:bg-white/[0.04]"}`}>
    <span className="h-7 w-7 shrink-0 rounded-full bg-white/[0.06] grid place-items-center text-xs font-mono text-slate-300">{i + 1}</span>
    <span className="min-w-0 flex-1 text-sm font-medium truncate">{l.title}</span>
    {l.video_url && <PlayCircle className="h-4 w-4 text-slate-500 shrink-0" />}
  </button>
);

export default function Lessons() {
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(null);
  const [form, setForm] = useState({ open: false, lesson: null });

  const load = () => api.get("/lessons").then((r) => setItems(r.data));
  useEffect(() => { load(); }, []);

  const remove = async (l) => {
    if (!window.confirm(`Excluir a aula "${l.title}"?`)) return;
    try {
      await api.delete(`/lessons/${l.id}`);
      toast.success("Aula excluída");
      setActive(null);
      load();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível excluir a aula"); }
  };

  return (
    <div data-testid="lessons-page" className="h-full flex">
      <aside className={`${active ? "hidden md:flex" : "flex"} w-full md:w-72 shrink-0 flex-col border-r border-white/[0.06] p-3 gap-2`}>
        <div className="flex items-center justify-between gap-3 px-1 py-1">
          <h1 className="text-lg font-semibold inline-flex items-center gap-2"><GraduationCap className="h-5 w-5 text-emerald-300" /> Treinamentos</h1>
          <Button data-testid="lesson-new-btn" size="sm" onClick={() => setForm({ open: true, lesson: null })} className="h-8 bg-emerald-500 hover:bg-emerald-400 text-emerald-950"><Plus className="h-4 w-4 mr-1" /> Nova aula</Button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-1">
          {items.map((l, i) => <LessonItem key={l.id} l={l} i={i} active={active?.id === l.id} onOpen={setActive} />)}
          {items.length === 0 && <p data-testid="lessons-empty" className="text-sm text-slate-500 px-2 py-6 text-center">Nenhuma aula ainda. Clique em "Nova aula".</p>}
        </div>
      </aside>
      <main className={`${active ? "flex" : "hidden md:flex"} flex-1 min-w-0 flex-col overflow-y-auto`}>
        {active ? (
          <div className="p-4 sm:p-8">
            <div className="max-w-4xl mx-auto flex items-center gap-2 mb-4">
              <Button data-testid="lesson-back-btn" variant="ghost" size="sm" onClick={() => setActive(null)} className="md:hidden h-8 text-slate-300"><ArrowLeft className="h-4 w-4 mr-1" /> Aulas</Button>
              <div className="flex-1" />
              <Button data-testid="lesson-edit-btn" variant="ghost" size="sm" onClick={() => setForm({ open: true, lesson: active })} className="h-8 text-slate-300"><Pencil className="h-3.5 w-3.5 mr-1" /> Editar</Button>
              <Button data-testid="lesson-delete-btn" variant="ghost" size="sm" onClick={() => remove(active)} className="h-8 text-slate-400 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5 mr-1" /> Excluir</Button>
            </div>
            <LessonView lesson={active} />
          </div>
        ) : (
          <div className="flex-1 grid place-items-center text-slate-500 text-sm">Escolha uma aula na lista.</div>
        )}
      </main>
      <LessonFormDialog open={form.open} lesson={form.lesson} onOpenChange={(o) => setForm((f) => ({ ...f, open: o }))}
        onSaved={(l) => { setActive(l); load(); }} />
    </div>
  );
}
