import { useEffect, useRef, useState } from "react";
import { initials } from "@/lib/initials";
import { useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useLiveEvents, playNewMessageSound } from "@/lib/realtime";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { avatarSrc } from "@/lib/avatar";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, MessageCircle, Bell, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DueDateBadge } from "@/components/DueDate";
import dayjs from "dayjs";
import "dayjs/locale/pt-br";
import relativeTime from "dayjs/plugin/relativeTime";
dayjs.extend(relativeTime);
dayjs.locale("pt-br");

const TABS = [
  { key: "all", label: "Todos" },
  { key: "me", label: "Meus" },
  { key: "unassigned", label: "Não atribuídos" },
  { key: "groups", label: "Grupos" },
];
const DUE_FILTERS = [
  { key: "late", label: "Atrasados", on: "border-rose-500/50 text-rose-300 bg-rose-500/10" },
  { key: "rescheduled", label: "Reagendados", on: "border-yellow-400/50 text-yellow-300 bg-yellow-400/10" },
  { key: "today", label: "Vencem hoje", on: "border-sky-400/50 text-sky-300 bg-sky-400/10" },
  { key: "soon", label: "Próx. 3 dias", on: "border-emerald-500/50 text-emerald-300 bg-emerald-500/10" },
];
const STATUS_LABELS = { open: "Aberto", in_progress: "Em Atendimento", pending: "Pendências", new: "Novos clientes", resolved: "Resolvido" };
const STATUS_STYLES = {
  open: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  in_progress: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  pending: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  resolved: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

export default function ConversationList({ activeId, onSelect, refreshKey, onSimulate }) {
  const [params, setParams] = useSearchParams();
  const [convs, setConvs] = useState([]);
  const [tab, setTab] = useState(params.get("assigned") || "all");
  const [status, setStatus] = useState(params.get("status") || "all");
  const [search, setSearch] = useState("");
  const [due, setDue] = useState(null);
  const [dueCounts, setDueCounts] = useState({});
  const [statusCounts, setStatusCounts] = useState({});
  const filterName = !TABS.some((t) => t.key === tab) ? params.get("name") : null;
  const clearFilter = () => { setTab("all"); setStatus("all"); setParams({}); };

  const load = async () => {
    const params = { status, assigned: tab, search: search || undefined };
    const [r, counts, sc] = await Promise.all([
      api.get("/conversations", { params: { ...params, due: tab === "groups" ? undefined : due || undefined } }),
      tab === "groups" ? Promise.resolve({ data: {} }) : api.get("/conversations/due-counts", { params }),
      api.get("/conversations/status-counts", { params: { assigned: tab, search: search || undefined } }).catch(() => ({ data: {} })),
    ]);
    setConvs(r.data);
    setDueCounts(counts.data);
    setStatusCounts(sc.data);
  };
  const [sound, setSound] = useState(() => localStorage.getItem("pz-sound") !== "off");
  const toggleSound = () => { const v = !sound; setSound(v); localStorage.setItem("pz-sound", v ? "on" : "off"); if (v) playNewMessageSound(); };
  const debounce = useRef(null);
  const [wait, setWait] = useState({ enabled: false, minutes: 5 });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const on = (e) => { setWait(e.detail); setNow(Date.now()); };
    window.addEventListener("pz-waiting", on);
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => { window.removeEventListener("pz-waiting", on); clearInterval(t); };
  }, []);
  const lateMin = (c) => (wait.enabled && c.waiting_since && c.status !== "resolved" && !c.is_group ? Math.floor((now - new Date(c.waiting_since)) / 60000) : -1);
  useLiveEvents((ev) => {
    if (ev.kind === "presence") return;
    if (ev.kind === "message" && ev.author === "customer" && sound) playNewMessageSound();
    clearTimeout(debounce.current);
    debounce.current = setTimeout(load, 150);
  });
  useEffect(() => {
    load();
    const i = setInterval(load, 30000);
    return () => clearInterval(i);
    /* eslint-disable-next-line */
  }, [tab, status, due, refreshKey]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); /* eslint-disable-next-line */ }, [search]);

  return (
    <div className={`h-full flex-col bg-[#0A0D14] w-full lg:w-96 border-r border-white/[0.06] shrink-0 ${activeId ? "hidden lg:flex" : "flex"}`}>
      <div className="p-4 border-b border-white/[0.06] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold tracking-tight">Caixa de entrada compartilhada</h2>
          <div className="flex items-center gap-1">
          <Button data-testid="sound-toggle-btn" size="icon" variant="ghost" onClick={toggleSound}
            title={sound ? "Som de nova mensagem: ligado" : "Som de nova mensagem: desligado"}
            className={`h-8 w-8 ${sound ? "text-emerald-300" : "text-slate-500"}`}>
            {sound ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          </Button>
          <Button data-testid="simulate-incoming-btn" size="sm" variant="outline" onClick={onSimulate}
            className="h-8 bg-transparent border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200 text-xs">
            <Plus className="h-3 w-3 mr-1" /> Simular msg
          </Button>
          </div>
        </div>
        <div className="relative">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input data-testid="conversations-search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente, telefone…" className="pl-9 h-9 text-sm bg-[#111622] border-white/[0.08]" />
        </div>
        <div className="flex gap-1 bg-[#111622] p-1 rounded-lg border border-white/[0.06]">
          {TABS.map((t) => (
            <button key={t.key} data-testid={`tab-${t.key}`} onClick={() => setTab(t.key)}
              className={`flex-1 text-[11px] sm:text-xs px-1 py-1.5 rounded-md transition whitespace-nowrap ${tab === t.key ? "bg-emerald-500/15 text-emerald-300 font-semibold" : "text-slate-400 hover:text-slate-200"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1 text-[11px] flex-wrap">
          {["all", "open", "in_progress", "pending", "new", "resolved"].map((s) => (
            <button key={s} data-testid={`status-${s}`} onClick={() => setStatus(s)}
              className={`px-2 py-1 rounded-md border ${status === s ? (s === "pending" ? "border-orange-500/40 text-orange-300 bg-orange-500/10" : s === "new" ? "border-sky-400/50 text-sky-300 bg-sky-400/10" : "border-emerald-500/40 text-emerald-300 bg-emerald-500/10") : "border-white/[0.06] text-slate-500 hover:text-slate-300"}`}>
              {s === "all" ? "Todos status" : STATUS_LABELS[s]}
              {["open", "in_progress", "pending", "new"].includes(s) && (
                <span data-testid={`status-count-${s}`} className={`ml-1 tabular-nums px-1 rounded ${statusCounts[s] ? (s === "pending" ? "bg-orange-500/20 text-orange-200" : s === "new" ? "bg-sky-400/20 text-sky-200" : "bg-white/10 text-slate-200") : "opacity-60"}`}>{statusCounts[s] ?? 0}</span>
              )}
            </button>
          ))}
        </div>
        {tab !== "groups" && (
          <div data-testid="due-filters" className="flex gap-1 text-[11px] flex-wrap items-center">
            <span className="text-amber-300 font-semibold mr-0.5">Vencimento:</span>
            {DUE_FILTERS.map((f) => (
              <button key={f.key} data-testid={`due-filter-${f.key}`} onClick={() => setDue(due === f.key ? null : f.key)}
                className={`px-2 py-1 rounded-md border inline-flex items-center gap-1 transition-colors ${due === f.key ? f.on : "border-white/[0.06] text-slate-500 hover:text-slate-300"}`}>
                {f.label}
                <span data-testid={`due-count-${f.key}`} className="tabular-nums opacity-80">{dueCounts[f.key] ?? 0}</span>
              </button>
            ))}
          </div>
        )}
        {filterName && (
          <div data-testid="agent-filter-banner" className="flex items-center justify-between gap-2 text-[11px] rounded-md border border-orange-500/30 bg-orange-500/10 text-orange-200 px-2.5 py-1.5">
            <span className="truncate">Mostrando: {filterName}</span>
            <button data-testid="agent-filter-clear" onClick={clearFilter} className="underline shrink-0 hover:text-white">Limpar filtro</button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {convs.length === 0 && (
          <div className="p-10 text-center text-slate-500 text-sm flex flex-col items-center gap-3">
            <MessageCircle className="h-8 w-8 text-slate-700" />
            {due ? "Nenhum cliente nesse filtro de vencimento." : "Nenhuma conversa neste filtro."}
          </div>
        )}
        {convs.map((c) => { const late = lateMin(c) >= wait.minutes; return (
          <button key={c.id} data-testid={`conv-item-${c.id}`} data-late={late ? "true" : "false"} onClick={() => onSelect(c.id)}
            className={`w-full text-left px-4 py-3 border-b border-white/[0.04] transition flex gap-3 ${late ? "bg-rose-500/[0.12] border-l-2 border-l-rose-500" : ""} ${activeId === c.id ? "bg-emerald-500/10 border-l-2 border-l-emerald-500" : late ? "" : "hover:bg-white/[0.03]"}`}>
            <Avatar className="h-10 w-10 shrink-0">
              <AvatarImage src={avatarSrc(c.customer_avatar)} className="object-cover" />
              <AvatarFallback className="bg-slate-800 text-slate-300 text-xs">{initials(c.customer_name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-sm truncate">{c.customer_name}</p>
                <span className="text-[10px] text-slate-500 shrink-0">{dayjs(c.last_message_at).fromNow(true)}</span>
              </div>
              <p className="text-xs text-slate-400 truncate mt-0.5">{c.last_message || "Sem mensagens ainda"}</p>
              {c.status === "pending" && c.pending_note && <p data-testid={`conv-pending-note-${c.id}`} className="text-[11px] text-orange-300/90 truncate mt-0.5">Pendência: {c.pending_note}</p>}
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                <Badge variant="outline" className={`text-[10px] py-0 px-1.5 h-4 rounded ${STATUS_STYLES[c.status]}`}>{STATUS_LABELS[c.status]}</Badge>
                <DueDateBadge billing={c.billing} compact testId={`conv-due-${c.id}`} />
                {c.assigned_to_name && <span data-testid={`conv-agent-${c.id}`} className="inline-flex items-center gap-1 text-[10px] text-slate-500">· <AgentAvatar userId={c.assigned_to} name={c.assigned_to_name} className="h-4 w-4" />{c.assigned_to_name}</span>}
                {late ? <span data-testid={`conv-late-${c.id}`} className="text-[10px] font-semibold text-rose-300 animate-pulse">· esperando há {lateMin(c)} min</span>
                  : c.status !== "resolved" && c.status !== "pending" && c.last_from === "customer" && <span data-testid={`conv-pending-${c.id}`} className="text-[10px] text-amber-300">· aguardando resposta</span>}
                {c.unread > 0 && c.status !== "resolved" && <span className="ml-auto text-[10px] bg-emerald-500 text-emerald-950 font-bold rounded-full h-4 min-w-4 px-1 grid place-items-center">{c.unread}</span>}
              </div>
            </div>
          </button>
        ); })}
      </div>
    </div>
  );
}
