import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL = "__all";
// shown two by two on the phone, in this order (the last cell is "Promoção em massa")
const DUES = [["active", "Em dia"], ["today", "Vence hoje"], ["overdue", "Vencidos"], ["yesterday", "Venceu ontem"], ["tomorrow", "Vence amanhã"], ["in2", "Em 2 dias"], ["week", "Vence na semana"]];

const TYPES = ["P2P", "IPTV", "IPTV + P2P"];
const CELL = { yes: "Com ponto celular", no: "Sem ponto celular" };
export const NO_FILTER = { plan: "", server: "", due: "", ctype: "", cell: "" };

const Pick = ({ testId, label, value, items, onChange, names = {} }) => (
  <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? "" : v)}>
    <SelectTrigger data-testid={testId} className="h-9 w-auto min-w-[140px] bg-[#0B0E14] border-white/[0.08] text-xs"><SelectValue /></SelectTrigger>
    <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-h-72">
      <SelectItem value={ALL}>{label}: todos</SelectItem>
      {items.map((m) => <SelectItem key={m} value={m}>{names[m] || m}</SelectItem>)}
    </SelectContent>
  </Select>
);

const DueChip = ({ id, label, value, onPick, n }) => (
  <button type="button" data-testid={`gclient-filter-due-${id || "all"}`} onClick={() => onPick(id)}
    className={`h-9 rounded-full border px-2 sm:px-3 text-[11px] sm:text-xs whitespace-nowrap overflow-hidden transition-colors ${value === id ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{label}{n != null && <span data-testid={`gclient-filter-count-${id || "all"}`} className="ml-1 tabular-nums opacity-80">({n})</span>}</button>
);

// Plan / server / due-date filters for the Gestão client list.
export function ClientFilters({ value, onChange, count, onCharge, onPromo, q = "", status = "active", refresh }) {
  const [lists, setLists] = useState({ plans: [], servers: [] });
  const [counts, setCounts] = useState({});
  useEffect(() => {
    const t = setTimeout(() => api.get("/gestao/due-counts", { params: { q, status, plan: value.plan, server: value.server, ctype: value.ctype, cell: value.cell } })
      .then((r) => setCounts(r.data)).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, status, value.plan, value.server, value.ctype, value.cell, refresh]);
  useEffect(() => { api.get("/gestao/lists").then((r) => setLists(r.data)).catch(() => {}); }, []);
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const active = Object.values(value).some(Boolean);
  return (
    <div data-testid="gclient-filters" className="mt-3 flex flex-wrap items-center gap-2">
      <Pick testId="gclient-filter-plan" label="Plano" value={value.plan} items={lists.plans || []} onChange={set("plan")} />
      <Pick testId="gclient-filter-server" label="Servidor" value={value.server} items={lists.servers || []} onChange={set("server")} />
      <Pick testId="gclient-filter-type" label="Tipo" value={value.ctype} items={TYPES} onChange={set("ctype")} />
      <Pick testId="gclient-filter-cell" label="Ponto celular" value={value.cell} items={Object.keys(CELL)} names={CELL} onChange={set("cell")} />
      <DueChip id="" label="Todos" value={value.due} onPick={set("due")} n={counts[""]} />
      <div data-testid="gclient-filter-dues" className="w-full sm:w-auto grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {DUES.map(([id, label]) => <DueChip key={id} id={id} label={label} value={value.due} onPick={set("due")} n={counts[id]} />)}
        {onPromo && <button type="button" data-testid="gclient-bulk-promo" onClick={onPromo} className="h-9 rounded-full border border-sky-500/50 bg-sky-500/10 px-3 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition-colors truncate">Promoção em massa</button>}
        <div className="col-span-2 sm:col-span-1 grid"><DueChip id="combined" label="Mensalidades somadas" value={value.due} onPick={set("due")} n={counts.combined} /></div>
      </div>
      {active && onCharge && <button type="button" data-testid="gclient-bulk-charge" onClick={onCharge} className="h-9 rounded-full bg-emerald-500 px-3 text-xs font-semibold text-emerald-950 hover:bg-emerald-400">Cobrar pelo WhatsApp</button>}
      {active && <span data-testid="gclient-filter-count" className="text-xs text-slate-400">{count} cliente(s) · <button type="button" data-testid="gclient-filter-clear" onClick={() => onChange(NO_FILTER)} className="underline hover:text-slate-200">limpar</button></span>}
    </div>
  );
}
