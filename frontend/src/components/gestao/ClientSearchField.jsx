import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fieldCls } from "@/components/gestao/shared";

// "Indicado por": type to search the Gestão clients and pick one (free text still allowed).
// strict + onPick: must pick a client from the list (e.g. new sale); typing without picking goes back to the chosen one.
export function ClientSearchField({ value, onChange, onPick, strict = false, placeholder = "Buscar cliente…", testId = "gclient-referred_by" }) {
  const [q, setQ] = useState(value || "");
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  useEffect(() => setQ(value || ""), [value]);
  useEffect(() => {
    clearTimeout(timer.current);
    if (!open || q.trim().length < 2) { setItems([]); return undefined; }
    timer.current = setTimeout(() => api.get("/gestao/clients", { params: { q: q.trim() } }).then((r) => setItems(r.data.slice(0, 8))).catch(() => {}), 250);
    return () => clearTimeout(timer.current);
  }, [q, open]);
  const pick = (name, c = null) => { onPick ? onPick(c) : onChange(name); setQ(name); setOpen(false); };
  return (
    <div className="relative">
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
      <Input data-testid={testId} value={q} placeholder={placeholder} className={`${fieldCls} pl-8 pr-8`}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => { setOpen(false); if (q !== value) (strict ? setQ(value || "") : onChange(q)); }, 150)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      {q && (
        <button type="button" data-testid={`${testId}-clear`} onClick={() => pick("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {open && items.length > 0 && (
        <ul data-testid={`${testId}-results`} className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-white/[0.1] bg-[#0f141f] shadow-xl">
          {items.map((c) => (
            <li key={c.id}>
              <button type="button" data-testid={`${testId}-option-${c.id}`} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c.name, c)}
                className="w-full text-left px-3 py-2 text-sm hover:bg-white/[0.05]">
                {c.name}{c.phone ? <span className="text-xs text-slate-500"> · {c.phone}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
