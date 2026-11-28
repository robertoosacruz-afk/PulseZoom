import { lazy, Suspense, useState } from "react";
import { ChevronDown, Reply, Forward, CornerDownRight, Pencil, Trash2, Plus, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const MINUTE = 60 * 1000;
const age = (m) => Date.now() - new Date(m.created_at).getTime();
const ours = (m) => (m.author === "attendant" || m.author === "bot") && !m.deleted;
export const canEdit = (m) => ours(m) && !m.contact && age(m) < 15 * MINUTE
  && (!m.attachment || (!m.attachment.sticker && ["image", "video", "document"].includes(m.attachment.kind)));
export const canDelete = (m) => ours(m) && age(m) < 48 * 60 * MINUTE;

// Hover/tap menu on a chat bubble: reply, forward, and for our own messages edit / delete for everyone.
const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const EmojiMart = lazy(() => import("@/components/EmojiMart"));

const ReactPicker = ({ m, open, onClose, onReact }) => (
  <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
    <DialogContent data-testid={`msg-react-picker-${m.id}`} className="w-auto max-w-[95vw] p-0 border-0 bg-transparent shadow-none [&>button]:hidden">
      <DialogTitle className="sr-only">Escolher reação</DialogTitle>
      <Suspense fallback={<div className="h-80 w-80 grid place-items-center bg-[#151821] rounded-xl"><Loader2 className="h-5 w-5 animate-spin text-emerald-400" /></div>}>
        <EmojiMart onPick={(e) => { onReact(m, m.team_reaction?.emoji === e ? "" : e); onClose(); }} />
      </Suspense>
    </DialogContent>
  </Dialog>
);

export const MessageActions = ({ m, onReply, onForward, onEdit, onDelete, onReact, align = "start" }) => {
  const [picker, setPicker] = useState(false);
  if (m.deleted || (!onReply && !onForward)) return null;
  const edit = onEdit && canEdit(m), del = onDelete && canDelete(m);
  const mine = m.team_reaction?.emoji;
  const quick = mine && !QUICK.includes(mine) ? [...QUICK, mine] : QUICK;
  return (
    <>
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
            {quick.map((e, i) => (
              <DropdownMenuItem key={e} data-testid={`msg-react-${m.id}-${i}`} onClick={() => onReact(m, mine === e ? "" : e)}
                className={`p-1.5 text-lg rounded-full justify-center ${mine === e ? "bg-emerald-500/20" : ""}`}>{e}</DropdownMenuItem>
            ))}
            <DropdownMenuItem data-testid={`msg-react-more-${m.id}`} title="Mais emojis" onClick={() => setTimeout(() => setPicker(true), 0)}
              className="h-9 w-9 p-0 rounded-full justify-center bg-white/[0.06] text-slate-300 focus:text-white"><Plus className="h-4 w-4" /></DropdownMenuItem>
          </div>
        )}
        {onReply && <DropdownMenuItem data-testid={`msg-reply-${m.id}`} onClick={() => onReply(m)}><Reply className="h-4 w-4 mr-2" /> Responder</DropdownMenuItem>}
        {onForward && <DropdownMenuItem data-testid={`msg-forward-${m.id}`} onClick={() => onForward(m)}><Forward className="h-4 w-4 mr-2" /> Encaminhar</DropdownMenuItem>}
        {edit && <DropdownMenuItem data-testid={`msg-edit-${m.id}`} onClick={() => onEdit(m)}><Pencil className="h-4 w-4 mr-2" /> {m.attachment ? "Editar legenda" : "Editar"}</DropdownMenuItem>}
        {del && <DropdownMenuItem data-testid={`msg-delete-${m.id}`} onClick={() => onDelete(m)} className="text-rose-300 focus:text-rose-200"><Trash2 className="h-4 w-4 mr-2" /> Apagar para todos</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {onReact && <ReactPicker m={m} open={picker} onClose={() => setPicker(false)} onReact={onReact} />}
    </>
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
