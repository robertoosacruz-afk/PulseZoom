import { Paperclip, Zap } from "lucide-react";

export const slashTerm = (text) => text.match(/(^|\s)\/(\S*)$/)?.[2]?.toLowerCase() ?? null;

export const filterQuick = (quick, term) =>
  quick.filter((q) => q.shortcut.toLowerCase().includes(term) || q.content.toLowerCase().includes(term)).slice(0, 6);

// Popup above the composer while typing "/atalho".
export const QuickSlash = ({ items, active, onPick, onHover }) => (
  <div data-testid="quick-slash-menu" className="mb-2 rounded-lg border border-white/[0.08] bg-[#111622] shadow-xl overflow-hidden">
    <p className="px-3 py-1.5 text-[11px] text-slate-500 flex items-center gap-1 border-b border-white/[0.06]">
      <Zap className="h-3 w-3 text-emerald-400" /> Respostas rápidas · ↑↓ e Enter
    </p>
    {items.length === 0 && <p data-testid="quick-slash-empty" className="px-3 py-2 text-xs text-slate-500">Nenhuma resposta encontrada.</p>}
    {items.map((q, i) => (
      <button key={q.id} type="button" data-testid={`quick-slash-${q.shortcut}`} onMouseEnter={() => onHover(i)}
        onMouseDown={(e) => { e.preventDefault(); onPick(q); }}
        className={`w-full text-left px-3 py-1.5 flex flex-col transition-colors ${i === active ? "bg-emerald-500/10" : "hover:bg-white/[0.04]"}`}>
        <span className="font-mono text-emerald-300 text-[11px] flex items-center gap-1">/{q.shortcut}{q.attachments?.length > 0 && <Paperclip className="h-3 w-3 text-slate-400" />}{q.attachments?.length > 1 && <span className="text-[10px] text-slate-400">{q.attachments.length}</span>}</span>
        <span className="text-xs text-slate-300 line-clamp-1">{q.content}</span>
      </button>
    ))}
  </div>
);
