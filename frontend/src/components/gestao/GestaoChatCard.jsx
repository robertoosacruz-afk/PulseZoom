import { useEffect, useState } from "react";
import { Store, ChevronDown, UserRound, ShoppingCart, Gift, Send } from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useLiveEvents } from "@/lib/realtime";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { brl, fmtDate, todayISO, payLabel } from "@/components/gestao/shared";
import { ChatPlanBox } from "@/components/gestao/ChatPlanBox";
import { ClientForm } from "@/components/gestao/ClientForm";
import { ReferralBadge } from "@/components/gestao/ReferralBadge";

// Chat header button: shows the Gestão record of this customer (purchases and what is still owed).
export function GestaoChatCard({ phone, conversationId, name }) {
  const [d, setD] = useState(null);
  const [pick, setPick] = useState("");
  const [tick, setTick] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState("");
  const navigate = useNavigate();
  const send = async (kind) => {
    setBusy(kind);
    try {
      const r = await api.post(`/gestao/clients/${d.client.id}/${kind}`, { conversation_id: conversationId });
      if (r.data.delivery === "failed") toast.error("WhatsApp desconectado: a mensagem não saiu");
      else toast.success(kind === "send-invoice" ? `Fatura enviada (${r.data.count} em aberto · ${brl(r.data.cents)})` : "Convite de indicação enviado");
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível enviar"); }
    setBusy("");
  };
  useEffect(() => {
    let live = true;
    if (phone) api.get("/gestao/by-phone", { params: { phone, client_id: pick } }).then((r) => { if (live) { setD(r.data); setSwitching(false); setLoaded(true); } }).catch(() => {});
    return () => { live = false; };
  }, [phone, pick, tick]);
  useEffect(() => { setD(null); setPick(""); setLoaded(false); }, [phone]);
  useLiveEvents((ev) => { if (ev.conv_id === conversationId && ev.kind === "billing") setTick((x) => x + 1); });
  if (!d && loaded) return (  // no ficha yet (e.g. a new reseller company): offer to create it from the chat
    <>
      <button type="button" data-testid="chat-gestao-btn" title="Cadastrar na Gestão" onClick={() => setCreating(true)}
        className="h-9 inline-flex items-center gap-1.5 rounded-md border border-dashed border-white/[0.12] px-2.5 text-xs text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40">
        <Store className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Gestão</span> +
      </button>
      <ClientForm open={creating} onOpenChange={setCreating} prefill={{ name: (name || "").replace(/^\+?[\d\s()-]+·\s*/, ""), phone: phone || "" }} onSaved={() => setTick((x) => x + 1)} />
    </>
  );
  if (!d) return null;
  const t = todayISO();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="chat-gestao-btn" title="Dados na Gestão"
          className={`h-9 inline-flex items-center gap-1.5 rounded-md border px-2.5 text-xs ${d.overdue_cents ? "border-rose-400/40 text-rose-300" : "border-white/[0.08] text-slate-300"} hover:bg-white/[0.04]`}>
          <Store className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Gestão</span>{d.owed_cents > 0 && <span className="tabular-nums">· {brl(d.owed_cents)}</span>}<ChevronDown className="h-3 w-3 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent data-testid="chat-gestao-card" align="end" className="w-80 bg-[#111622] border-white/[0.08] text-slate-100 p-4">
        <p className="font-semibold truncate">{d.client.name}</p>
        {d.matches?.length > 1 && (
          <div data-testid="chat-gestao-matches" className="mt-1.5 flex flex-wrap gap-1">
            <span className="text-[10px] text-slate-500 w-full">Este número é de {d.matches.length} clientes:</span>
            {d.matches.map((m) => (
              <button key={m.id} type="button" data-testid={`chat-gestao-match-${m.id}`} onClick={() => { if (m.id !== d.client.id) { setSwitching(true); setPick(m.id); } }}
                className={`rounded-full border px-2 py-0.5 text-[10px] ${m.id === d.client.id ? "border-emerald-500 text-emerald-300" : "border-white/[0.1] text-slate-400 hover:text-slate-200"}`}>{m.name}</button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-slate-400">{[d.client.document, d.client.address?.city].filter(Boolean).join(" · ") || "Cliente da Gestão"}{d.client.status === "cancelled" ? " · cadastro cancelado" : ""}</p>
        {(d.client.info?.client_type || d.client.info?.has_cell_point != null) && (
          <div data-testid="chat-gestao-type" className="mt-2 flex flex-wrap gap-1.5">
            {d.client.info.client_type && <span data-testid="chat-gestao-client-type" className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">{d.client.info.client_type}</span>}
            {d.client.info.has_cell_point != null && <span data-testid="chat-gestao-cell" className={`rounded-full border px-2 py-0.5 text-[10px] ${d.client.info.has_cell_point ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-white/[0.1] text-slate-400"}`}>{d.client.info.has_cell_point ? "Com ponto celular" : "Sem ponto celular"}</span>}
          </div>
        )}
        <div className="mt-2"><ReferralBadge clientId={d.client.id} testId="chat-gestao-referrals" /></div>
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="rounded-lg bg-white/[0.03] p-2"><p data-testid="chat-gestao-owed" className="text-sm font-bold text-amber-300 tabular-nums">{brl(d.owed_cents)}</p><p className="text-[10px] text-slate-500">a pagar</p></div>
          <div className="rounded-lg bg-white/[0.03] p-2"><p data-testid="chat-gestao-overdue" className="text-sm font-bold text-rose-300 tabular-nums">{brl(d.overdue_cents)}</p><p className="text-[10px] text-slate-500">vencido</p></div>
          <div className="rounded-lg bg-white/[0.03] p-2"><p className="text-sm font-bold tabular-nums">{d.sales_count}</p><p className="text-[10px] text-slate-500">compras</p></div>
        </div>
        <div data-testid="chat-gestao-body" className={switching ? "pointer-events-none opacity-40" : ""}>
        <ChatPlanBox key={d.client.id} conversationId={conversationId} client={d.client} charge={d.plan_charge} onPaid={() => setTick((n) => n + 1)} />
        <div className="grid grid-cols-2 gap-2 mt-3">
          <button type="button" data-testid="chat-gestao-open-client" onClick={() => navigate(`/gestao/clientes?abrir=${d.client.id}&chat=${conversationId}`)}
            className="h-9 rounded-lg border border-white/[0.1] text-xs flex items-center justify-center gap-1.5 hover:border-emerald-500/50 hover:text-emerald-300"><UserRound className="h-3.5 w-3.5" /> Abrir ficha</button>
          <button type="button" data-testid="chat-gestao-new-sale" disabled={d.client.status === "cancelled"} onClick={() => navigate(`/gestao/vendas?nova=1&cliente=${d.client.id}&chat=${conversationId}`)}
            className="h-9 rounded-lg bg-emerald-500 text-emerald-950 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-emerald-400 disabled:opacity-40"><ShoppingCart className="h-3.5 w-3.5" /> Lançar venda</button>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <button type="button" data-testid="chat-gestao-send-invoice" disabled={!!busy || !d.open_count} onClick={() => send("send-invoice")} title={d.open_count ? "Envia ao cliente todas as cobranças em aberto, com o Pix" : "Sem cobrança em aberto"}
            className="h-9 rounded-lg border border-amber-400/40 text-amber-200 text-xs flex items-center justify-center gap-1.5 hover:bg-amber-400/10 disabled:opacity-40"><Send className="h-3.5 w-3.5" /> {busy === "send-invoice" ? "Enviando…" : "Enviar fatura"}</button>
          <button type="button" data-testid="chat-gestao-referral-invite" disabled={!!busy || d.client.status === "cancelled"} onClick={() => send("referral-invite")}
            className="h-9 rounded-lg border border-pink-400/40 text-pink-200 text-xs flex items-center justify-center gap-1.5 hover:bg-pink-400/10 disabled:opacity-40"><Gift className="h-3.5 w-3.5" /> {busy === "referral-invite" ? "Enviando…" : "Convidar p/ indicar"}</button>
        </div>
        {d.open.length > 0 && (
          <div className="mt-3">
            <p className="text-[11px] text-slate-400 mb-1">Próximas parcelas ({d.open_count})</p>
            {d.open.map((r) => (
              <p key={r.id} className={`text-xs flex justify-between ${r.due_date < t ? "text-rose-300" : "text-slate-300"}`}>
                <span>{fmtDate(r.due_date)} · {r.of ? `${r.number}/${r.of}` : `mensalidade ${r.number}`}</span><span className="tabular-nums">{brl(r.amount_cents)}</span>
              </p>
            ))}
          </div>
        )}
        {d.sales.length > 0 && (
          <div className="mt-3">
            <p className="text-[11px] text-slate-400 mb-1">Últimas compras</p>
            {d.sales.map((s) => (
              <p key={s.id} className={`text-xs flex justify-between gap-2 ${s.status === "cancelled" ? "line-through opacity-50" : "text-slate-300"}`}>
                <span className="truncate">{fmtDate(s.sale_date)} · {s.items.map((i) => i.name).join(", ")} · {payLabel(s)}</span><span className="tabular-nums shrink-0">{brl(s.total_cents)}</span>
              </p>
            ))}
          </div>
        )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
