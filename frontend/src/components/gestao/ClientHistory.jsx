import { useState } from "react";
import { History } from "lucide-react";

const when = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Everything that changed in the ficha: who, when, and each field before → after
export function ClientHistory({ items = [] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 8);
  return (
    <div data-testid="gclient-history">
      <p className="text-sm font-semibold mb-2 flex items-center gap-1.5"><History className="h-4 w-4 text-slate-400" /> Histórico de alterações</p>
      {items.length === 0 && <p data-testid="gclient-history-empty" className="text-xs text-slate-500">Nenhuma alteração registrada ainda.</p>}
      <ol className="space-y-2 border-l border-white/[0.08] pl-3">
        {shown.map((h) => (
          <li key={h.id} data-testid={`gclient-history-${h.id}`} className="text-xs">
            <p className="text-slate-200"><span className="font-medium">{h.action}</span> <span className="text-slate-500">· {h.by_name} · {when(h.at)}</span></p>
            {h.changes.map((c, i) => (
              <p key={i} className="text-slate-400 mt-0.5"><span className="text-slate-500">{c.field}:</span> <span className="line-through decoration-slate-600">{c.old}</span> → <span className="text-emerald-300/90">{c.new}</span></p>
            ))}
          </li>
        ))}
      </ol>
      {items.length > 8 && <button type="button" data-testid="gclient-history-more" onClick={() => setAll(!all)} className="mt-2 text-[11px] text-sky-400 hover:text-sky-300">{all ? "Mostrar menos" : `Ver tudo (${items.length})`}</button>}
    </div>
  );
}
