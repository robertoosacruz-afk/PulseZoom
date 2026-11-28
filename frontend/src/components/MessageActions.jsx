import { ChevronDown, Reply, Forward, CornerDownRight, Pencil, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const MINUTE = 60 * 1000;
const age = (m) => Date.now() - new Date(m.created_at).getTime();
const ours = (m) => (m.author === "attendant" || m.author === "bot") && !m.deleted;
export const canEdit = (m) => ours(m) && !m.contact && age(m) < 15 * MINUTE
  && (!m.attachment || (!m.attachment.sticker && ["image", "video", "document"].includes(m.attachment.kind)));
export const canDelete = (m) => ours(m) && age(m) < 48 * 60 * MINUTE;

// Hover/tap menu on a chat bubble: reply, forward, and for our own messages edit / delete for everyone.
const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export const MessageActions = ({ m, onReply, onForward, onEdit, onDelete, onReact, align = "start" }) => {
  if (m.deleted || (!onReply && !onForward)) return null;
  const edit = onEdit && canEdit(m), del = onDelete && canDelete(m);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button data-testid={`msg-actions-${m.id}`} type="button" title="Responder ou encaminhar"
          className="self-start mt-1 h-7 w-7 shrink-0 grid place-items-center rounded-full text-slate-400 bg-white/[0.04] hover:bg-white/[0.1] hover:text-slate-100 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100 transition-opacity">
          <ChevronDown className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="bg-[#111622] border-white/[0.08] text-slate-100">
        {onReact && (
          <div data-testid={`msg-react-row-${m.id}`} className="flex gap-0.5 px-1 pb-1 mb-1 border-b border-white/[0.06]">
            {QUICK.map((e) => (
              <DropdownMenuItem key={e} data-testid={`msg-react-${m.id}-${QUICK.indexOf(e)}`} onClick={() => onReact(m, m.team_reaction?.emoji === e ? "" : e)}
                className={`p-1.5 text-lg rounded-full justify-center ${m.team_reaction?.emoji === e ? "bg-emerald-500/20" : ""}`}>{e}</DropdownMenuItem>
            ))}
          </div>
        )}
        {onReply && <DropdownMenuItem data-testid={`msg-reply-${m.id}`} onClick={() => onReply(m)}><Reply className="h-4 w-4 mr-2" /> Responder</DropdownMenuItem>}
        {onForward && <DropdownMenuItem data-testid={`msg-forward-${m.id}`} onClick={() => onForward(m)}><Forward className="h-4 w-4 mr-2" /> Encaminhar</DropdownMenuItem>}
        {edit && <DropdownMenuItem data-testid={`msg-edit-${m.id}`} onClick={() => onEdit(m)}><Pencil className="h-4 w-4 mr-2" /> {m.attachment ? "Editar legenda" : "Editar"}</DropdownMenuItem>}
        {del && <DropdownMenuItem data-testid={`msg-delete-${m.id}`} onClick={() => onDelete(m)} className="text-rose-300 focus:text-rose-200"><Trash2 className="h-4 w-4 mr-2" /> Apagar para todos</DropdownMenuItem>}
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
  <p data-testid="forwarded-tag" className="text-[10px] italic opacity-75 flex items-center gap-1 mb-0.5">
    <CornerDownRight className="h-3 w-3" /> Encaminhada
  </p>
);
