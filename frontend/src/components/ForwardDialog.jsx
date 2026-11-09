import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Forward, Loader2, Plus, Search, Users, X } from "lucide-react";
import { toast } from "sonner";

const fetchChats = async (search) => {
  const params = { status: "all", search: search || undefined };
  const [people, groups] = await Promise.all([
    api.get("/conversations", { params: { ...params, assigned: "all" } }),
    api.get("/conversations", { params: { ...params, assigned: "groups" } }),
  ]);
  return [...people.data, ...groups.data].slice(0, 60);
};

const ChatRow = ({ c, checked, onToggle }) => (
  <label data-testid={`forward-target-${c.id}`} className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-white/[0.04] cursor-pointer">
    <Checkbox checked={checked} onCheckedChange={onToggle} />
    <span className="min-w-0 flex-1">
      <span className="text-sm truncate flex items-center gap-1.5">{c.is_group && <Users className="h-3.5 w-3.5 text-sky-300 shrink-0" />}{c.customer_name}</span>
      {c.customer_phone && <span className="block text-xs text-slate-500">{c.customer_phone}</span>}
    </span>
  </label>
);

// Pick chats (or type new numbers) to forward a message, photo, video or file to.
export const ForwardDialog = ({ message, onOpenChange, currentId, onDone, sendUrl, withCaption, title = "Encaminhar mensagem", description = 'Vai marcada como "Encaminhada" no WhatsApp.', actionLabel = "Encaminhar" }) => {
  const [caption, setCaption] = useState("");
  const [search, setSearch] = useState("");
  const [chats, setChats] = useState([]);
  const [picked, setPicked] = useState({});
  const [phones, setPhones] = useState([]);
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const open = !!message;

  useEffect(() => { if (!open) { setSearch(""); setPicked({}); setPhones([]); setPhone(""); setCaption(""); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => fetchChats(search).then((list) => setChats(list.filter((c) => c.id !== currentId))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [open, search, currentId]);

  const ids = Object.keys(picked).filter((k) => picked[k]);
  const addPhone = () => {
    const p = phone.trim();
    if (p.replace(/\D/g, "").length < 8) return toast.error("Digite um número válido com DDD");
    setPhones((l) => (l.includes(p) ? l : [...l, p]));
    setPhone("");
  };
  const send = async () => {
    setSending(true);
    try {
      const r = await api.post(sendUrl || `/messages/${message.id}/forward`, { conversation_ids: ids, phones, ...(withCaption ? { caption } : {}) });
      const failed = r.data.sent.filter((x) => x.delivery === "failed").length;
      if (failed) toast.error(`${failed} encaminhamento(s) não entregue(s) — o WhatsApp está conectado?`);
      else toast.success(`Enviado para ${r.data.sent.length} conversa(s)`);
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Não foi possível encaminhar");
    } finally { setSending(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="forward-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-slate-400">{description}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input data-testid="forward-phone-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Novo número, ex. 11 98888-7777"
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addPhone())} className="bg-[#111622] border-white/[0.08]" />
          <Button data-testid="forward-phone-add" variant="outline" onClick={addPhone} className="bg-transparent border-white/[0.08] shrink-0"><Plus className="h-4 w-4" /></Button>
        </div>
        {phones.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {phones.map((p) => (
              <span key={p} data-testid="forward-phone-chip" className="inline-flex items-center gap-1 text-xs bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 rounded-full px-2 py-0.5">
                {p}<button type="button" onClick={() => setPhones((l) => l.filter((x) => x !== p))}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <Input data-testid="forward-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar conversa ou grupo…"
            className="pl-8 bg-[#111622] border-white/[0.08]" />
        </div>
        <div className="max-h-64 overflow-y-auto -mx-2">
          {chats.map((c) => <ChatRow key={c.id} c={c} checked={!!picked[c.id]} onToggle={(v) => setPicked((p) => ({ ...p, [c.id]: !!v }))} />)}
          {chats.length === 0 && <p className="text-xs text-slate-500 px-2 py-3">Nenhuma conversa encontrada.</p>}
        </div>
        {withCaption && (
          <Textarea data-testid="forward-caption-input" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={1000} rows={2}
            placeholder="Mensagem junto com a imagem (opcional)" className="resize-none bg-[#111622] border-white/[0.08] text-sm" />
        )}
        <Button data-testid="forward-send-btn" disabled={sending || (!ids.length && !phones.length)} onClick={send}
          className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Forward className="h-4 w-4 mr-1.5" />}
          {actionLabel}{ids.length + phones.length ? ` (${ids.length + phones.length})` : ""}
        </Button>
      </DialogContent>
    </Dialog>
  );
};
