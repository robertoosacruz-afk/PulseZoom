import { SaveContactButton } from "@/components/SaveContactButton";
import { MessageActions, ReplyQuote, ForwardedTag } from "@/components/MessageActions";
import { StickyNote, Bot, AlertCircle, Info, Clock, UserRound, MessageCircle, RotateCw, Check, CheckCheck, Ban } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import dayjs from "dayjs";
import { MessageAttachment } from "@/components/MessageAttachment";
import { AgentAvatar } from "@/components/AgentAvatar";

const Time = ({ at, className }) => <p className={`text-[10px] mt-1 whitespace-nowrap ${className}`}>{dayjs(at).format("DD/MM HH:mm")}</p>;

const TICKS = {
  sent: { Icon: Check, cls: "text-white/70", label: "Enviada (ainda não recebida)" },
  delivered: { Icon: CheckCheck, cls: "text-white/70", label: "Recebida pelo cliente" },
  read: { Icon: CheckCheck, cls: "text-[#53bdeb] drop-shadow-[0_0_1px_rgba(0,0,0,0.6)]", label: "Lida pelo cliente" },
};

const Ticks = ({ delivery }) => {
  const t = TICKS[delivery];
  if (!t) return null;
  return <t.Icon data-testid={`delivery-${delivery}`} aria-label={t.label} className={`h-4 w-4 mt-1 ${t.cls}`} strokeWidth={delivery === "read" ? 3 : 2.5}><title>{t.label}</title></t.Icon>;
};

const Failed = ({ id }) => {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try { await api.post(`/messages/${id}/retry`); toast.success("Reenviando…"); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível reenviar"); }
    finally { setBusy(false); }
  };
  return (
    <span data-testid="delivery-failed" className="inline-flex items-center gap-1.5 text-[10px] text-rose-200 mt-1">
      <AlertCircle className="h-3 w-3" /> Não entregue
      <button data-testid={`retry-message-${id}`} type="button" onClick={retry} disabled={busy}
        className="inline-flex items-center gap-1 underline underline-offset-2 font-semibold hover:text-white disabled:opacity-50">
        <RotateCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} /> Reenviar
      </button>
    </span>
  );
};

const fold = (c) => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Wraps accent/case-insensitive matches of `q` inside `text` with <mark>.
const Highlight = ({ text, q }) => {
  const needle = fold(q || "");
  if (needle.length < 2) return text;
  let flat = "";
  const map = [];
  [...text].reduce((pos, ch) => { const f = fold(ch); for (const x of f) { flat += x; map.push(pos); } return pos + ch.length; }, 0);
  const out = [];
  let from = 0, cursor = 0, i;
  while ((i = flat.indexOf(needle, from)) !== -1) {
    const s = map[i], e = (map[i + needle.length] ?? text.length);
    if (s > cursor) out.push(text.slice(cursor, s));
    out.push(<mark key={s} className="bg-amber-300 text-slate-900 rounded px-0.5">{text.slice(s, e)}</mark>);
    cursor = e; from = i + needle.length;
  }
  out.push(text.slice(cursor));
  return out;
};

const Body = ({ m, hl, onOpenContact }) => (
  <>
    {m.attachment && <div className="mb-1"><MessageAttachment a={m.attachment} /></div>}
    {m.contact ? (
      <div data-testid="contact-card" className="min-w-[200px]">
        <div className="flex items-center gap-2.5 py-1">
          <span className="h-9 w-9 rounded-full bg-white/15 grid place-items-center shrink-0"><UserRound className="h-4 w-4" /></span>
          <span className="min-w-0">
            <span data-testid="contact-card-name" className="block text-sm font-semibold truncate">{m.contact.name}</span>
            <span className="block text-xs opacity-80">{m.contact.phone}</span>
          </span>
        </div>
        {onOpenContact && m.contact.phone && (
          <div className="mt-1.5 border-t border-white/15 pt-1.5 flex items-center gap-2">
            <button data-testid="contact-card-chat-btn" type="button" onClick={() => onOpenContact(m.contact)}
              className="flex-1 whitespace-nowrap text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-80 transition-opacity">
              <MessageCircle className="h-3.5 w-3.5" /> Conversar
            </button>
            {m.author === "customer" && <><span className="h-4 w-px bg-white/15" /><SaveContactButton contact={m.contact} /></>}
          </div>
        )}
      </div>
    ) : m.text && <p className="text-sm whitespace-pre-wrap leading-relaxed break-words"><Highlight text={m.text} q={hl} /></p>}
  </>
);

const jump = (id) => document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });

const Reactions = ({ m }) => {
  const list = [[m.customer_reaction, "Cliente"], [m.team_reaction, "Equipe"]].filter(([r]) => r?.emoji);
  if (!list.length || m.deleted) return null;
  return (
    <div data-testid={`msg-reactions-${m.id}`} className="flex gap-1 mt-1">
      {list.map(([r, who]) => (
        <span key={who} title={`${who}${r.by && r.by !== who ? ` · ${r.by}` : ""}`}
          className="px-1.5 py-0.5 rounded-full bg-black/30 border border-white/10 text-sm leading-none">{r.emoji}</span>
      ))}
    </div>
  );
};

const Deleted = ({ m }) => (
  <p data-testid={`msg-deleted-${m.id}`} className="text-sm italic inline-flex items-center gap-1.5">
    <Ban className="h-3.5 w-3.5" /> Mensagem apagada{m.deleted_by_name && m.deleted_by_name !== m.author_name ? ` por ${m.deleted_by_name}` : ""}
  </p>
);

export const MessageBubble = ({ m, group, hl, active, onOpenContact, onReply, onForward, onEdit, onDelete, onReact }) => {
  const ring = active ? " ring-2 ring-amber-400/80 ring-offset-2 ring-offset-[#0A0D14]" : "";
  if (m.author === "system")
    return (
      <div className="flex justify-center">
        <span className="text-[11px] text-slate-400 bg-white/[0.04] border border-white/[0.06] rounded-full px-3 py-1 inline-flex items-center gap-1.5">
          <Info className="h-3 w-3" /> {m.text} · {dayjs(m.created_at).format("HH:mm")}
        </span>
      </div>
    );
  if (m.author === "note")
    return (
      <div className={`mx-auto max-w-[80%]${ring} bg-amber-950/40 border border-amber-500/30 text-amber-200 rounded-xl p-3 text-xs shadow-inner`}>
        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-amber-400 mb-1">
          <StickyNote className="h-3 w-3" /> Nota interna · {m.author_name}
        </div>
        <p className="leading-relaxed whitespace-pre-wrap"><Highlight text={m.text} q={hl} /></p>
        <Time at={m.created_at} className="text-amber-500/70 text-right" />
      </div>
    );
  if (m.author === "customer")
    return (
      <div className="group flex justify-start items-start gap-1">
        <div className={`${m.customer_deleted ? "bg-rose-950/30 border-rose-500/25" : m.attachment?.sticker ? "bg-transparent border-transparent" : "bg-[#1A2130] border-white/[0.05] shadow-sm"}${ring} text-slate-100 rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[80%] sm:max-w-[65%] border`}>
          {group && <p data-testid="group-sender-name" className="text-[11px] font-semibold text-sky-300 mb-0.5">{m.author_name}</p>}
          {m.customer_deleted && (
            <p data-testid={`msg-customer-deleted-${m.id}`} className="text-[10px] font-medium text-rose-300 mb-1 inline-flex items-center gap-1">
              <Ban className="h-3 w-3" /> Apagada pelo cliente · só a equipe vê
            </p>
          )}
          {m.forwarded && <ForwardedTag />}
          {m.reply_to && <ReplyQuote q={m.reply_to} onJump={jump} />}
          <Body m={m} hl={hl} onOpenContact={onOpenContact} />
          <Reactions m={m} />
          <div className="flex items-center gap-1">
            {m.edited && <span data-testid={`msg-edited-${m.id}`} className="text-[10px] italic text-slate-500">Editada</span>}
            <Time at={m.created_at} className="text-slate-500" />
          </div>
        </div>
        <MessageActions m={m} onReply={onReply} onForward={onForward} onReact={onReact} />
      </div>
    );
  const bot = m.author === "bot";
  return (
    <div className="group flex justify-end items-start gap-1">
      <MessageActions m={m} onReply={onReply} onForward={onForward} onEdit={onEdit} onDelete={onDelete} onReact={onReact} align="end" />
      <div className={`${m.deleted ? "bg-white/[0.04] border border-white/[0.08] text-slate-400" : m.attachment?.sticker ? "bg-transparent text-slate-300" : `${bot ? "bg-cyan-800/80" : "bg-emerald-600/90"} text-white shadow-md`} rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[80%] sm:max-w-[65%]${ring}`}>
        <p className={`text-[10px] opacity-75 mb-0.5 ${m.deleted ? "block" : "inline-flex"} items-center gap-1`}>
          {bot && <Bot className="h-3 w-3" />}{bot ? "Mensagem automática" : m.author_name}
        </p>
        {m.deleted ? <Deleted m={m} /> : (<>
        {m.forwarded && <ForwardedTag />}
        {m.reply_to && <ReplyQuote q={m.reply_to} onJump={jump} />}
        <Body m={m} hl={hl} onOpenContact={onOpenContact} />
          <Reactions m={m} />
        {m.delivery === "failed" && <Failed id={m.id} />}
        {m.delivery === "queued" && (
          <span data-testid="delivery-queued" className="inline-flex items-center gap-1 text-[10px] text-white/80 mt-1">
            <Clock className="h-3 w-3" /> Enviando…
          </span>
        )}
        </>)}
        <div className="flex items-center justify-end gap-1">
          {m.edited && !m.deleted && <span data-testid={`msg-edited-${m.id}`} className="text-[10px] italic text-white/70 mt-1">Editada</span>}
          {(m.edit_delivery === "failed" || m.revoke_delivery === "failed") && (
            <span data-testid={`msg-action-failed-${m.id}`} className="text-[10px] text-rose-300 mt-1">· não alterada no WhatsApp</span>
          )}
          <Time at={m.created_at} className={m.deleted ? "text-slate-500" : "text-white/70"} />
          {!m.deleted && <Ticks delivery={m.delivery} />}
        </div>
      </div>
      {!bot && <AgentAvatar userId={m.author_id} name={m.author_name} className="h-7 w-7 mt-0.5" testId={`msg-agent-avatar-${m.id}`} />}
    </div>
  );
};
