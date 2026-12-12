import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff, UserCheck, UserX, AlertCircle, UserRound, CalendarClock } from "lucide-react";
import { api } from "@/lib/api";
import { brl } from "@/components/gestao/shared";

const CARDS = [
  ["active", "Ativos", UserCheck, "bg-emerald-700/70"],
  ["overdue", "Vencidos", UserX, "bg-rose-800/80"],
  ["yesterday", "Ontem", AlertCircle, "bg-rose-950/80"],
  ["today", "Hoje", UserRound, "bg-amber-600/70"],
  ["tomorrow", "Amanhã", UserRound, "bg-yellow-800/70"],
  ["in2", "Em 2 dias", CalendarClock, "bg-blue-700/70"],
];
const pct = (n, total) => `${total ? ((n / total) * 100).toFixed(2) : "0.00"}%`;

// Financeiro: clients with a plan by due situation (count, % of all and monthly value); the eye hides the money.
export function DueOverview() {
  const [d, setD] = useState(null);
  const nav = useNavigate();
  const [show, setShow] = useState(() => localStorage.getItem("gfin-due-show") !== "0");
  useEffect(() => { api.get("/gestao/due-overview").then((r) => setD(r.data)).catch(() => setD(null)); }, []);
  const toggle = () => { localStorage.setItem("gfin-due-show", show ? "0" : "1"); setShow(!show); };
  return (
    <section data-testid="gfin-due-overview" className="rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4">
      <div className="flex items-center gap-2">
        <p className="font-semibold text-sm flex-1 tracking-wide uppercase">Vencimentos</p>
        <button type="button" data-testid="gfin-due-eye" onClick={toggle} title={show ? "Esconder valores" : "Mostrar valores"}
          className="h-8 w-9 grid place-items-center rounded-md border border-white/[0.12] text-slate-300 hover:bg-white/[0.06]">
          {show ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 lg:grid-cols-3 gap-2.5">
        {CARDS.map(([k, label, Icon, tone]) => (
          <button type="button" key={k} data-testid={`gfin-due-${k}`} onClick={() => nav(`/gestao/clientes?venc=${k}`)} title={`Ver clientes: ${label}`}
            className="text-left rounded-lg border border-white/[0.08] overflow-hidden hover:border-white/25 hover:-translate-y-0.5 transition-[transform,border-color] duration-150">
            <div className={`${tone} px-3 py-2 flex items-center gap-1.5 text-sm text-white/90`}>
              <Icon className="h-4 w-4" /><span className="flex-1">{label}</span>
              <span data-testid={`gfin-due-${k}-pct`} className="tabular-nums text-xs">{d ? pct(d[k].count, d.total) : "…"}</span>
            </div>
            <div className="px-3 py-3 flex items-baseline justify-between gap-2 bg-black/20">
              <span data-testid={`gfin-due-${k}-count`} className="text-xl font-bold tabular-nums">{d ? d[k].count : "…"}</span>
              <span data-testid={`gfin-due-${k}-value`} className="text-sm tabular-nums text-slate-300">{!d ? "" : show ? brl(d[k].cents) : "R$ •••"}</span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
