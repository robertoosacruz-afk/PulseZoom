import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Loader2, Megaphone } from "lucide-react";
import { toast } from "sonner";

const fmt = (d) => d.split("-").reverse().join("/");
const minutes = (s) => (s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`);

// Sends a banner to every customer that is late or due within 7 days, one by one 5-10 s apart.
export const BroadcastDialog = ({ banner, onOpenChange }) => {
  const [audience, setAudience] = useState(null);
  const [caption, setCaption] = useState("");
  const [sending, setSending] = useState(false);
  const open = !!banner;

  useEffect(() => {
    if (!open) { setAudience(null); setCaption(""); return; }
    api.get("/banners/audience").then((r) => setAudience(r.data)).catch(() => setAudience({ count: 0, items: [] }));
  }, [open]);

  const send = async () => {
    setSending(true);
    try {
      const r = await api.post(`/banners/${banner.id}/broadcast`, { caption });
      toast.success(`${r.data.queued} envio(s) na fila · termina em cerca de ${minutes(r.data.eta_seconds)}`);
      onOpenChange(false);
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível enviar em massa"); }
    finally { setSending(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="broadcast-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar em massa</DialogTitle>
          <DialogDescription className="text-slate-400">Clientes atrasados ou que vencem nos próximos 7 dias. Um por vez, com 5 a 10 segundos entre cada envio.</DialogDescription>
        </DialogHeader>
        {!audience ? <Loader2 className="h-5 w-5 animate-spin text-emerald-400 mx-auto" /> : (
          <>
            <p data-testid="broadcast-count" className="text-sm"><span className="text-2xl font-semibold text-emerald-300 mr-1.5">{audience.count}</span>cliente(s) vão receber</p>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-white/[0.06] divide-y divide-white/[0.04]">
              {audience.items.map((c) => (
                <div key={c.id} data-testid={`broadcast-target-${c.id}`} className="flex items-center justify-between px-3 py-1.5 text-xs">
                  <span className="truncate">{c.name}</span>
                  <span className={c.status === "late" ? "text-rose-400" : c.status === "rescheduled" ? "text-amber-300" : "text-emerald-300"}>
                    {c.status === "late" ? "Atrasado" : "Vence"} {fmt(c.date)}
                  </span>
                </div>
              ))}
              {audience.count === 0 && <p className="text-xs text-slate-500 p-3">Nenhum cliente nesse período.</p>}
            </div>
          </>
        )}
        <Textarea data-testid="broadcast-caption-input" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={1000} rows={2}
          placeholder="Mensagem junto com o banner (opcional)" className="resize-none bg-[#111622] border-white/[0.08] text-sm" />
        <Button data-testid="broadcast-send-btn" disabled={sending || !audience?.count} onClick={send}
          className="w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
          {sending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Megaphone className="h-4 w-4 mr-1.5" />}
          Enviar para {audience?.count || 0} cliente(s)
        </Button>
      </DialogContent>
    </Dialog>
  );
};
