import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Last 12 months of a reseller: new signups, active companies and cancellations.
export function ResellerReport({ url, testId = "reseller-report" }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get(url).then((r) => setRows(r.data)).catch(() => setRows([])); }, [url]);
  if (!rows) return <p className="text-xs text-slate-500">Carregando relatório…</p>;
  const total = rows.reduce((t, r) => ({ s: t.s + r.signups, c: t.c + r.cancelled }), { s: 0, c: 0 });
  return (
    <div data-testid={testId}>
      <p className="text-[11px] text-slate-400 mb-2">Últimos 12 meses: {total.s} cadastros · {total.c} cancelamentos · {rows[rows.length - 1]?.active || 0} ativas agora. Ativas = situação no dia 1º de cada mês.</p>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 10 }} />
            <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 10 }} />
            <Tooltip contentStyle={{ background: "#0B0E14", border: "1px solid rgba(255,255,255,0.1)", fontSize: 12 }} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="signups" name="Cadastros" fill="#38bdf8" radius={[3, 3, 0, 0]} />
            <Bar dataKey="cancelled" name="Cancelamentos" fill="#fb7185" radius={[3, 3, 0, 0]} />
            <Line type="monotone" dataKey="active" name="Ativas" stroke="#34d399" strokeWidth={2} dot={{ r: 2 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// Owner: report of one reseller in a dialog.
export function ResellerReportButton({ c }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid={`company-reseller-report-${c.id}`} onClick={() => setOpen(true)} className="h-8 rounded-md border border-white/[0.1] px-3 text-xs text-slate-300 inline-flex items-center gap-1"><BarChart3 className="h-3.5 w-3.5" /> Relatório</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-[#111622] border-white/[0.08] text-slate-100 max-w-2xl">
          <DialogHeader><DialogTitle>Relatório da revenda · {c.company}</DialogTitle></DialogHeader>
          {open && <ResellerReport url={`/admin/companies/${c.id}/reseller-report`} testId={`owner-reseller-report-${c.id}`} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
