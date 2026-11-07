import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Smartphone, UserRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

const phoneSupported = typeof navigator !== "undefined" && "contacts" in navigator && "select" in (navigator.contacts || {});

export const ContactPickerDialog = ({ open, onOpenChange, onPick }) => {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    const t = setTimeout(() => api.get("/contacts", { params: { search, limit: 30 } })
      .then((r) => setItems(r.data.items.filter((c) => c.phone))).finally(() => setLoading(false)), 250);
    return () => clearTimeout(t);
  }, [search, open]);
  useEffect(() => { if (!open) { setSearch(""); setSending(null); } }, [open]);

  const pick = async (c, key) => {
    setSending(key);
    try { await onPick(c); onOpenChange(false); } finally { setSending(null); }
  };

  const fromPhone = async () => {
    try {
      const [c] = await navigator.contacts.select(["name", "tel"], { multiple: false });
      if (!c) return;
      const tel = c.tel?.[0];
      if (!tel) return toast.error("Esse contato não tem telefone");
      await pick({ name: c.name?.[0] || tel, phone: tel }, "phone");
    } catch { toast.error("Não foi possível abrir a agenda do celular"); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="contact-picker-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar contato</DialogTitle>
          <DialogDescription className="text-slate-400">O cliente recebe um cartão de contato no WhatsApp.</DialogDescription>
        </DialogHeader>
        <Button data-testid="contact-picker-phone-btn" variant="outline" onClick={fromPhone} disabled={!phoneSupported || !!sending}
          className="w-full justify-start bg-transparent border-white/[0.08] h-11">
          {sending === "phone" ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Smartphone className="h-4 w-4 mr-2 text-emerald-300" />}
          Escolher da agenda do celular
        </Button>
        {!phoneSupported && <p data-testid="contact-picker-phone-unsupported" className="text-[11px] text-slate-500 -mt-2">Disponível só no Chrome do Android. Use a agenda do sistema abaixo.</p>}
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <Input data-testid="contact-picker-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar na agenda do sistema…"
            className="pl-8 bg-[#111622] border-white/[0.08]" />
        </div>
        <div className="max-h-72 overflow-y-auto -mx-2">
          {loading && <p className="text-xs text-slate-500 px-2 py-3">Carregando…</p>}
          {!loading && items.length === 0 && <p data-testid="contact-picker-empty" className="text-xs text-slate-500 px-2 py-3">Nenhum contato encontrado.</p>}
          {!loading && items.map((c) => (
            <button key={c.id} data-testid={`contact-picker-item-${c.id}`} disabled={!!sending} onClick={() => pick(c, c.id)}
              className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-white/[0.04] text-left disabled:opacity-50">
              <span className="h-8 w-8 rounded-full bg-emerald-500/10 text-emerald-300 grid place-items-center shrink-0">
                {sending === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRound className="h-4 w-4" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm truncate">{c.name}</span>
                <span className="block text-xs text-slate-500">{c.phone}</span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};
