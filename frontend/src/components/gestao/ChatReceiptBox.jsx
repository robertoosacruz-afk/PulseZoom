import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FileText } from "lucide-react";
import { api, API } from "@/lib/api";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { ReminderMedia } from "@/components/gestao/ReminderExtras";

// Shown right after "dar baixa" in the chat: the payment receipt written as a WhatsApp message (store template), editable before sending.
export function ChatReceiptBox({ paid, onClose }) {
  const [text, setText] = useState(paid.message);
  const [busy, setBusy] = useState(false);
  const [wide, setWide] = useState(() => window.innerWidth >= 1024);
  useEffect(() => { const f = () => setWide(window.innerWidth >= 1024); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const [media, setMedia] = useState(paid.media || null); // photo/video saved in the receipt template (can be removed here)
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/gestao/receivables/${paid.id}/send-receipt`, { message: text, conversation_id: paid.conversationId || "", media });
      if (r.data.delivery === "failed") toast.error("O WhatsApp não enviou o comprovante. Confira a conexão.");
      else toast.success("Comprovante enviado no chat");
      onClose();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível enviar o comprovante"); }
    finally { setBusy(false); }
  };
  const bubble = (
    <div className="rounded-lg rounded-tr-none bg-[#005c4b] px-3 py-2 text-[13px] text-white whitespace-pre-wrap">
      {media && (media.kind === "video"
        ? <video src={`${API}/media/${media.file_id}`} controls className="mb-1.5 max-h-48 rounded-md" />
        : <img src={`${API}/media/${media.file_id}`} alt="" className="mb-1.5 max-h-48 rounded-md object-contain" />)}
      {text}
    </div>
  );
  return (
    <Popover open={wide}>
    <PopoverAnchor asChild>
    <div data-testid="chat-receipt-box" className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">
      <p className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> Enviar comprovante do pagamento?</p>
      <Textarea data-testid="chat-receipt-message" rows={8} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
        className="mt-1.5 text-xs bg-[#0B0E14] border-white/[0.08]" placeholder="Comprovante que vai escrito no chat" />
      {!wide && (
        <details data-testid="chat-receipt-preview-inline" className="mt-2">
          <summary className="cursor-pointer text-[11px] text-emerald-300">Ver como o cliente vai receber</summary>
          <div className="mt-1 max-h-72 overflow-y-auto">{bubble}</div>
        </details>
      )}
      <ReminderMedia id="receipt" media={media} onChange={setMedia} />
      <div className="mt-2 flex gap-1.5">
        <button type="button" data-testid="chat-receipt-send" disabled={busy} onClick={send}
          className="h-8 flex-1 rounded-md bg-emerald-500 text-emerald-950 text-[11px] font-semibold hover:bg-emerald-400 disabled:opacity-50">{busy ? "Enviando…" : "Enviar comprovante"}</button>
        <button type="button" data-testid="chat-receipt-skip" onClick={onClose} className="h-8 rounded-md border border-white/[0.1] px-2.5 text-[11px] text-slate-400 hover:text-slate-200">Agora não</button>
      </div>
    </div>
    </PopoverAnchor>
    {/* beside the card on larger screens, so the message box stays easy to edit */}
    <PopoverContent data-testid="chat-receipt-preview" side="right" align="start" sideOffset={16} collisionPadding={12}
      onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
      className="w-[360px] max-h-[75vh] overflow-y-auto bg-[#0b141a] border-white/[0.08] p-3">
      <p className="text-[11px] text-slate-400 mb-2">Como o cliente vai receber</p>
      {bubble}
    </PopoverContent>
    </Popover>
  );
}
