import { useEffect, useState } from "react";
import { Lock, Unlock, ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GPage, Empty, brl, toCents, fmtDate, fieldCls } from "@/components/gestao/shared";

const time = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const Line = ({ k, v, tone = "" }) => <div className="flex justify-between text-sm py-1"><span className="text-slate-400">{k}</span><span className={`tabular-nums ${tone}`}>{v}</span></div>;

// Everything received in this register's period, any method (mensalidades por PIX, cartão...).
export function Received({ c }) {
  const rows = Object.entries(c.received_by_method || {}).sort((a, b) => b[1] - a[1]);
  return (
    <div data-testid="gcash-received" className="mt-3 border-t border-white/[0.06] pt-2">
      <div className="flex justify-between text-sm py-1"><span className="font-semibold">Recebido no período (todas as formas)</span><span data-testid="gcash-received-total" className="tabular-nums font-bold text-emerald-300">{brl(c.received_cents || 0)}</span></div>
      {rows.map(([m, v]) => <Line key={m} k={m} v={brl(v)} />)}
      {!rows.length && <p className="text-[11px] text-slate-500">Nenhuma baixa ou venda à vista ainda.</p>}
      <p className="text-[10px] text-slate-500 mt-1">Só o que foi pago em dinheiro entra em "Deve ter na gaveta".</p>
    </div>
  );
}

function OpenCash({ c, onChange }) {
  const [move, setMove] = useState({ type: "sangria", amount: "", note: "" });
  const [counted, setCounted] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => { setBusy(true); try { onChange((await fn()).data); toast.success(ok); } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível concluir"); } finally { setBusy(false); } };
  const addMove = () => { if (!toCents(move.amount)) return toast.error("Informe o valor"); run(() => api.post("/gestao/cash/movement", { ...move, amount_cents: toCents(move.amount) }), move.type === "sangria" ? "Sangria registrada" : "Suprimento registrado").then(() => setMove({ ...move, amount: "", note: "" })); };
  const close = () => run(() => api.post("/gestao/cash/close", { counted_cents: toCents(counted) }), "Caixa fechado");
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div data-testid="gcash-open-card" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.05] p-5">
        <p className="text-xs text-emerald-300 font-semibold flex items-center gap-1.5"><Unlock className="h-3.5 w-3.5" /> Caixa aberto · {time(c.opened_at)} por {c.opened_by_name}</p>
        <p className="text-xs text-slate-400 mt-3">Deve ter na gaveta</p>
        <p data-testid="gcash-expected" className="text-3xl font-extrabold tabular-nums">{brl(c.expected_cents)}</p>
        <div className="mt-3 border-t border-white/[0.06] pt-2">
          <Line k="Abertura" v={brl(c.opening_cents)} />
          <Line k="Vendas em dinheiro" v={`+ ${brl(c.sales_cents)}`} tone="text-emerald-300" />
          <Line k="Parcelas recebidas em dinheiro" v={`+ ${brl(c.installments_cents)}`} tone="text-emerald-300" />
          <Line k="Suprimentos" v={`+ ${brl(c.supply_cents)}`} tone="text-emerald-300" />
          <Line k="Sangrias" v={`- ${brl(c.withdraw_cents)}`} tone="text-rose-300" />
          <Line k="Despesas pagas em dinheiro" v={`- ${brl(c.expenses_cents)}`} tone="text-rose-300" />
        </div>
        <Received c={c} />
      </div>
      <div className="space-y-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#111622]/90 p-5">
          <p className="text-sm font-semibold">Sangria ou suprimento</p>
          <div className="flex gap-2 mt-3">
            {[["sangria", "Sangria (retirar)", ArrowUpCircle], ["suprimento", "Suprimento (colocar)", ArrowDownCircle]].map(([t, l, I]) => (
              <button key={t} type="button" data-testid={`gcash-type-${t}`} onClick={() => setMove({ ...move, type: t })}
                className={`flex-1 rounded-lg border px-2 py-2 text-xs flex items-center justify-center gap-1.5 transition-colors ${move.type === t ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-white/[0.08] text-slate-400"}`}><I className="h-3.5 w-3.5" />{l}</button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3">
            <Input data-testid="gcash-move-amount" inputMode="decimal" placeholder="0,00" value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} className={fieldCls} />
            <Input data-testid="gcash-move-note" placeholder="Motivo" value={move.note} onChange={(e) => setMove({ ...move, note: e.target.value })} className={`${fieldCls} col-span-2`} />
          </div>
          <Button data-testid="gcash-move-save" disabled={busy} onClick={addMove} variant="outline" className="mt-3 w-full bg-transparent border-white/[0.1]">Registrar</Button>
          {c.movements.length > 0 && <div className="mt-3 space-y-1">{c.movements.map((m) => <p key={m.id} className="text-[11px] text-slate-400">{time(m.at)} · {m.type} {brl(m.amount_cents)} {m.note && `· ${m.note}`} · {m.by_name}</p>)}</div>}
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#111622]/90 p-5">
          <p className="text-sm font-semibold">Fechar o caixa</p>
          <Label className="text-xs text-slate-400 mt-3 block">Quanto tem na gaveta agora (R$)</Label>
          <Input data-testid="gcash-counted" inputMode="decimal" placeholder="0,00" value={counted} onChange={(e) => setCounted(e.target.value)} className={`${fieldCls} mt-1`} />
          {counted && <p data-testid="gcash-diff" className={`text-xs mt-2 ${toCents(counted) - c.expected_cents === 0 ? "text-emerald-300" : "text-amber-300"}`}>Diferença: {brl(toCents(counted) - c.expected_cents)}</p>}
          <Button data-testid="gcash-close" disabled={busy || !counted} onClick={close} className="mt-3 w-full bg-rose-500 hover:bg-rose-400 text-white"><Lock className="h-4 w-4 mr-1.5" /> Fechar caixa</Button>
        </div>
      </div>
    </div>
  );
}

function ClosedCash({ onOpen }) {
  const [opening, setOpening] = useState("");
  return (
    <div data-testid="gcash-closed-card" className="rounded-2xl border border-white/[0.07] bg-[#111622]/90 p-6 max-w-md">
      <p className="text-sm font-semibold flex items-center gap-2"><Lock className="h-4 w-4 text-slate-400" /> Caixa fechado</p>
      <Label className="text-xs text-slate-400 mt-4 block">Valor de abertura (troco na gaveta)</Label>
      <Input data-testid="gcash-opening" inputMode="decimal" placeholder="0,00" value={opening} onChange={(e) => setOpening(e.target.value)} className={`${fieldCls} mt-1`} />
      <Button data-testid="gcash-open" onClick={() => onOpen(toCents(opening))} className="mt-3 w-full bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Unlock className="h-4 w-4 mr-1.5" /> Abrir caixa</Button>
    </div>
  );
}

export default function GCash() {
  const [cash, setCash] = useState(undefined);
  const [history, setHistory] = useState([]);
  const load = () => {
    api.get("/gestao/cash/current").then((r) => setCash(r.data)).catch(() => toast.error("Não foi possível carregar o caixa"));
    api.get("/gestao/cash/history").then((r) => setHistory(r.data));
  };
  useEffect(load, []);
  const open = async (opening_cents) => { try { setCash((await api.post("/gestao/cash/open", { opening_cents })).data); toast.success("Caixa aberto"); } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível abrir"); } };
  return (
    <GPage testId="gcash-page" title="Caixa diário" subtitle="Um caixa único da loja: abertura, sangria, suprimento e fechamento.">
      {cash === undefined ? null : cash ? <OpenCash c={cash} onChange={(c) => (c.status === "closed" ? load() : setCash(c))} /> : <ClosedCash onOpen={open} />}
      <p className="text-sm font-semibold mt-8 mb-2">Fechamentos anteriores</p>
      <div className="rounded-xl border border-white/[0.07] divide-y divide-white/[0.05] bg-[#111622]/90">
        {history.map((h) => {
          const diff = h.counted_cents - h.closing_expected_cents;
          return (
            <div key={h.id} data-testid={`gcash-history-${h.id}`} className="px-4 py-3 flex items-center gap-3 text-sm">
              <div className="flex-1 min-w-0"><p>{fmtDate(h.date)}</p><p className="text-[11px] text-slate-500 truncate">{time(h.opened_at)} – {time(h.closed_at)} · fechado por {h.closed_by_name}</p>{h.received_cents != null && <p data-testid={`gcash-history-received-${h.id}`} className="text-[11px] text-emerald-300/90">Recebido no dia (todas as formas): {brl(h.received_cents)}</p>}</div>
              <div className="text-right"><p className="tabular-nums">{brl(h.counted_cents)}</p><p className={`text-[11px] tabular-nums ${diff === 0 ? "text-emerald-300" : "text-amber-300"}`}>{diff === 0 ? "Conferido" : `Diferença ${brl(diff)}`}</p></div>
            </div>
          );
        })}
      </div>
      {history.length === 0 && <Empty testId="gcash-history-empty">Nenhum fechamento ainda.</Empty>}
    </GPage>
  );
}
