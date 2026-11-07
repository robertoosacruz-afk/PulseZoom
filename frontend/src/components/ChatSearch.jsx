import { useEffect, useMemo, useState } from "react";
import { ChevronUp, ChevronDown, X, Search } from "lucide-react";

export const norm = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const searchable = (m) => `${m.text || ""} ${m.attachment?.filename || ""}`;

// Search bar for the open chat; reports the active match id and the query to highlight.
export const ChatSearch = ({ messages, onClose, onActive }) => {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const matches = useMemo(() => {
    const t = norm(q.trim());
    return t.length < 2 ? [] : messages.filter((m) => norm(searchable(m)).includes(t)).map((m) => m.id);
  }, [q, messages]);

  useEffect(() => { setIdx(matches.length - 1); }, [q]); // eslint-disable-line
  const current = matches[idx] ?? null;
  useEffect(() => { onActive(current, q.trim()); }, [current, q]); // eslint-disable-line

  const go = (d) => matches.length && setIdx((i) => (i + d + matches.length) % matches.length);
  return (
    <div data-testid="chat-search-bar" className="px-4 py-2 border-b border-white/[0.06] bg-[#0A0D14]/80 flex items-center gap-2">
      <Search className="h-3.5 w-3.5 text-slate-500 shrink-0" />
      <input data-testid="chat-search-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") go(e.shiftKey ? 1 : -1); if (e.key === "Escape") onClose(); }}
        placeholder="Buscar nesta conversa…"
        className="flex-1 min-w-0 bg-transparent outline-none text-sm text-slate-200 placeholder:text-slate-600" />
      <span data-testid="chat-search-count" className="text-xs text-slate-400 tabular-nums shrink-0">
        {q.trim().length < 2 ? "" : matches.length ? `${idx + 1} de ${matches.length}` : "Nada encontrado"}
      </span>
      <button data-testid="chat-search-prev" onClick={() => go(-1)} disabled={!matches.length} title="Anterior (mais antiga)"
        className="p-1 rounded text-slate-400 hover:text-emerald-300 hover:bg-white/[0.05] disabled:opacity-30"><ChevronUp className="h-4 w-4" /></button>
      <button data-testid="chat-search-next" onClick={() => go(1)} disabled={!matches.length} title="Próxima (mais recente)"
        className="p-1 rounded text-slate-400 hover:text-emerald-300 hover:bg-white/[0.05] disabled:opacity-30"><ChevronDown className="h-4 w-4" /></button>
      <button data-testid="chat-search-close" onClick={onClose} title="Fechar busca"
        className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-white/[0.05]"><X className="h-4 w-4" /></button>
    </div>
  );
};
