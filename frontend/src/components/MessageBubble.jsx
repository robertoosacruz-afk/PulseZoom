import { StickyNote, Bot, AlertCircle, Info, Clock } from "lucide-react";
import dayjs from "dayjs";
import { MessageAttachment } from "@/components/MessageAttachment";

const Time = ({ at, className }) => <p className={`text-[10px] mt-1 ${className}`}>{dayjs(at).format("HH:mm")}</p>;

const Failed = () => (
  <span data-testid="delivery-failed" className="inline-flex items-center gap-1 text-[10px] text-rose-200 mt-1">
    <AlertCircle className="h-3 w-3" /> Não entregue — o WhatsApp está desconectado?
  </span>
);

const Body = ({ m }) => (
  <>
    {m.attachment && <div className="mb-1"><MessageAttachment a={m.attachment} /></div>}
    {m.text && <p className="text-sm whitespace-pre-wrap leading-relaxed break-words">{m.text}</p>}
  </>
);

export const MessageBubble = ({ m, group }) => {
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
      <div className="mx-auto max-w-[80%] bg-amber-950/40 border border-amber-500/30 text-amber-200 rounded-xl p-3 text-xs shadow-inner">
        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-amber-400 mb-1">
          <StickyNote className="h-3 w-3" /> Nota interna · {m.author_name}
        </div>
        <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
        <Time at={m.created_at} className="text-amber-500/70 text-right" />
      </div>
    );
  if (m.author === "customer")
    return (
      <div className="flex justify-start">
        <div className="bg-[#1A2130] text-slate-100 rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[85%] sm:max-w-[65%] border border-white/[0.05] shadow-sm">
          {group && <p data-testid="group-sender-name" className="text-[11px] font-semibold text-sky-300 mb-0.5">{m.author_name}</p>}
          <Body m={m} />
          <Time at={m.created_at} className="text-slate-500" />
        </div>
      </div>
    );
  const bot = m.author === "bot";
  return (
    <div className="flex justify-end">
      <div className={`${bot ? "bg-cyan-800/80" : "bg-emerald-600/90"} text-white rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[85%] sm:max-w-[65%] shadow-md`}>
        <p className="text-[10px] opacity-75 mb-0.5 inline-flex items-center gap-1">
          {bot && <Bot className="h-3 w-3" />}{bot ? "Mensagem automática" : m.author_name}
        </p>
        <Body m={m} />
        {m.delivery === "failed" && <Failed />}
        {m.delivery === "queued" && (
          <span data-testid="delivery-queued" className="inline-flex items-center gap-1 text-[10px] text-white/80 mt-1">
            <Clock className="h-3 w-3" /> Enviando…
          </span>
        )}
        <Time at={m.created_at} className="text-white/70 text-right" />
      </div>
    </div>
  );
};
