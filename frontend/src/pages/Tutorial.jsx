import { useMemo, useState } from "react";
import { BookOpen, CheckCircle2, Circle, Lightbulb, Search, Rocket, MessageSquare, Timer, BookUser, Zap, Store, Image, BarChart2, Settings } from "lucide-react";
import { Input } from "@/components/ui/input";
import { CHAPTERS, TUTORIAL_UPDATED } from "@/lib/tutorialContent";

const Icons = { Rocket, MessageSquare, Timer, BookUser, Zap, Store, Image, BarChart2, Settings };
const READ_KEY = "pz-tutorial-read";
const fmt = (iso) => iso.split("-").reverse().join("/");
const isNew = (iso) => (Date.now() - new Date(`${iso}T12:00:00`)) / 86400000 <= 15;
const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Section({ s, read, toggle }) {
  return (
    <article id={`sec-${s.id}`} data-testid={`tutorial-section-${s.id}`} className="rounded-xl border border-white/[0.07] bg-[#111622]/90 p-5 scroll-mt-6">
      <div className="flex items-start gap-3">
        <h3 className="flex-1 font-semibold">{s.title}
          {isNew(s.updated) && <span data-testid={`tutorial-new-${s.id}`} className="ml-2 align-middle rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">NOVO</span>}
        </h3>
        <button type="button" data-testid={`tutorial-read-${s.id}`} onClick={() => toggle(s.id)}
          className={`shrink-0 flex items-center gap-1 text-[11px] ${read ? "text-emerald-300" : "text-slate-500 hover:text-slate-300"}`}>
          {read ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />} {read ? "Lido" : "Marcar como lido"}
        </button>
      </div>
      <ol className="mt-3 space-y-2">
        {s.steps.map((t, i) => (
          <li key={i} className="flex gap-3 text-sm text-slate-300 leading-relaxed">
            <span className="mt-0.5 h-5 w-5 shrink-0 rounded-full bg-white/[0.06] grid place-items-center text-[10px] font-bold text-slate-400">{i + 1}</span><span>{t}</span>
          </li>
        ))}
      </ol>
      {s.tips?.map((t, i) => (
        <p key={i} className="mt-3 flex gap-2 rounded-lg bg-amber-400/[0.07] border border-amber-400/20 p-2.5 text-xs text-amber-100/90"><Lightbulb className="h-4 w-4 shrink-0 text-amber-300" />{t}</p>
      ))}
      <p className="mt-3 text-[10px] text-slate-600">Atualizado em {fmt(s.updated)}</p>
    </article>
  );
}

export default function Tutorial() {
  const [q, setQ] = useState("");
  const [read, setRead] = useState(() => new Set(JSON.parse(localStorage.getItem(READ_KEY) || "[]")));
  const toggle = (id) => {
    const n = new Set(read);
    n.has(id) ? n.delete(id) : n.add(id);
    localStorage.setItem(READ_KEY, JSON.stringify([...n]));
    setRead(n);
  };
  const chapters = useMemo(() => {
    if (!q.trim()) return CHAPTERS;
    const w = norm(q.trim());
    return CHAPTERS.map((c) => ({ ...c, sections: c.sections.filter((s) => norm([s.title, ...s.steps, ...(s.tips || [])].join(" ")).includes(w)) })).filter((c) => c.sections.length);
  }, [q]);
  const total = CHAPTERS.reduce((t, c) => t + c.sections.length, 0);
  const done = CHAPTERS.reduce((t, c) => t + c.sections.filter((s) => read.has(s.id)).length, 0);
  return (
    <div data-testid="tutorial-page" className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-400">Aprenda a usar</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1 flex items-center gap-3"><BookOpen className="h-8 w-8 text-emerald-400" /> Tutorial do sistema</h1>
        <p className="mt-2 text-sm text-slate-400">Tudo o que o sistema faz, passo a passo. Atualizado em <span data-testid="tutorial-updated" className="text-slate-200">{fmt(TUTORIAL_UPDATED)}</span> — itens com <span className="text-emerald-300 font-semibold">NOVO</span> mudaram nos últimos 15 dias.</p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <Input data-testid="tutorial-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar no tutorial (ex.: recibo, áudio, meta)" className="pl-9 bg-[#111622] border-white/[0.08]" />
          </div>
          <div data-testid="tutorial-progress" className="flex items-center gap-2 text-xs text-slate-400">
            <div className="h-2 w-40 rounded-full bg-white/[0.06] overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${(done / total) * 100}%` }} /></div>
            {done} de {total} lidos
          </div>
        </div>
        <div className="mt-8 grid lg:grid-cols-[220px_1fr] gap-8">
          <nav className="hidden lg:block sticky top-6 self-start space-y-1" data-testid="tutorial-index">
            {CHAPTERS.map((c) => {
              const Icon = Icons[c.icon] || BookOpen;
              const n = c.sections.filter((s) => read.has(s.id)).length;
              return (
                <a key={c.id} href={`#cap-${c.id}`} data-testid={`tutorial-index-${c.id}`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/[0.04]">
                  <Icon className="h-4 w-4 text-emerald-400" /><span className="flex-1 truncate">{c.title}</span><span className="text-[10px] text-slate-500">{n}/{c.sections.length}</span>
                </a>
              );
            })}
          </nav>
          <div className="space-y-10 min-w-0">
            {chapters.length === 0 && <p data-testid="tutorial-empty" className="text-sm text-slate-500">Nada encontrado para "{q}".</p>}
            {chapters.map((c) => {
              const Icon = Icons[c.icon] || BookOpen;
              return (
                <section key={c.id} id={`cap-${c.id}`} data-testid={`tutorial-chapter-${c.id}`} className="scroll-mt-6">
                  <h2 className="text-lg font-bold flex items-center gap-2 mb-3"><Icon className="h-5 w-5 text-emerald-400" /> {c.title}</h2>
                  <div className="space-y-3">{c.sections.map((s) => <Section key={s.id} s={s} read={read.has(s.id)} toggle={toggle} />)}</div>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
