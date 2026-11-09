import { ChevronDown, Reply, Forward, CornerDownRight } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// Hover/tap menu on a chat bubble: reply quoting it, or forward it to other chats.
export const MessageActions = ({ m, onReply, onForward, align = "start" }) => {
  if (!onReply && !onForward) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button data-testid={`msg-actions-${m.id}`} type="button" title="Responder ou encaminhar"
          className="self-start mt-1 h-7 w-7 shrink-0 grid place-items-center rounded-full text-slate-400 bg-white/[0.04] hover:bg-white/[0.1] hover:text-slate-100 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100 transition-opacity">
          <ChevronDown className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="bg-[#111622] border-white/[0.08] text-slate-100">
        {onReply && <DropdownMenuItem data-testid={`msg-reply-${m.id}`} onClick={() => onReply(m)}><Reply className="h-4 w-4 mr-2" /> Responder</DropdownMenuItem>}
        {onForward && <DropdownMenuItem data-testid={`msg-forward-${m.id}`} onClick={() => onForward(m)}><Forward className="h-4 w-4 mr-2" /> Encaminhar</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const quoteLabel = (q) => (q.author === "customer" ? q.author_name || "Cliente" : q.author === "bot" ? "Mensagem automática" : q.author_name || "Você");

// The quoted message shown at the top of a reply bubble.
export const ReplyQuote = ({ q, onJump }) => (
  <button type="button" data-testid="reply-quote" onClick={() => q.id && onJump?.(q.id)}
    className="w-full text-left mb-1.5 rounded-md bg-black/20 border-l-[3px] border-sky-300/80 px-2 py-1 hover:bg-black/30 transition-colors">
    <span className="block text-[11px] font-semibold text-sky-200 truncate">{quoteLabel(q)}</span>
    <span className="block text-xs opacity-80 line-clamp-2 break-words">{q.text || "Mensagem"}</span>
  </button>
);

export const ForwardedTag = () => (
  <p data-testid="forwarded-tag" className="text-[10px] italic opacity-75 inline-flex items-center gap-1 mb-0.5">
    <CornerDownRight className="h-3 w-3" /> Encaminhada
  </p>
);
