import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";

export const REPORT_STATUS = {
  read: ["Leu", "text-sky-300 border-sky-500/30 bg-sky-500/10"],
  delivered: ["Recebeu", "text-emerald-300 border-emerald-500/30 bg-emerald-500/10"],
  sent: ["Enviado", "text-slate-200 border-white/10 bg-white/[0.04]"],
  failed: ["Falhou", "text-rose-300 border-rose-500/30 bg-rose-500/10"],
  pending: ["Na fila", "text-amber-300 border-amber-500/30 bg-amber-500/10"],
  paused: ["Pausado", "text-amber-300 border-amber-500/30 bg-amber-500/10"],
  cancelled: ["Cancelado", "text-slate-400 border-white/10 bg-white/[0.02]"],
};
const ORDER = ["read", "delivered", "sent", "failed", "pending", "paused", "cancelled"];

// Who read, received, failed or is still waiting in one bulk banner send.
export const BroadcastReport = ({ broadcastId, onOpenChange }) => {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState(null);
  useEffect(() => {
    if (!broadcastId) { setData(null); setFilter(null); return; }
    api.get(`/broadcasts/${broadcastId}/report`).then((r) => setData(r.data)).catch(() => setData({ items: [], counts: {} }));
  }, [broadcastId]);
  const shown = (data?.items || []).filter((i) => !filter || i.status === filter)
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

  return (
    <Dialog open={!!broadcastId} onOpenChange={onOpenChange}>
      <DialogContent data-testid="broadcast-report" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-md">
        <DialogHeader>
          <DialogTitle>Relatório do envio</DialogTitle>
          <DialogDescription className="text-slate-400">{data?.banner_title || "…"} · "Leu" e "Recebeu" dependem da confirmação do WhatsApp do cliente.</DialogDescription>
        </DialogHeader>
        {!data ? <Loader2 className="h-5 w-5 animate-spin text-emerald-400 mx-auto" /> : (
          <>
            <div className="flex flex-wrap gap-1.5">
              <button data-testid="report-filter-all" type="button" onClick={() => setFilter(null)}
                className={`px-2 py-1 rounded-full text-[11px] border ${!filter ? "border-emerald-500/40 text-emerald-300" : "border-white/[0.08] text-slate-400"}`}>Todos {data.items.length}</button>
              {ORDER.filter((k) => data.counts[k]).map((k) => (
                <button key={k} data-testid={`report-filter-${k}`} type="button" onClick={() => setFilter(filter === k ? null : k)}
                  className={`px-2 py-1 rounded-full text-[11px] border transition-colors ${filter === k ? REPORT_STATUS[k][1] : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>
                  {REPORT_STATUS[k][0]} <b className="tabular-nums">{data.counts[k]}</b>
                </button>
              ))}
            </div>
            <div className="max-h-80 overflow-y-auto rounded-lg border border-white/[0.06] divide-y divide-white/[0.04]">
              {shown.map((i) => (
                <div key={i.conversation_id} data-testid={`report-row-${i.conversation_id}`} className="flex items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm truncate">{i.name}</p>
                    <p className="text-[11px] text-slate-500">{i.phone}</p>
                  </div>
                  <span data-testid={`report-status-${i.conversation_id}`} className={`px-2 py-0.5 rounded-full text-[11px] border ${REPORT_STATUS[i.status]?.[1] || ""}`}>{REPORT_STATUS[i.status]?.[0] || i.status}</span>
                </div>
              ))}
              {shown.length === 0 && <p className="text-xs text-slate-500 p-3">Ninguém nesse filtro.</p>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
