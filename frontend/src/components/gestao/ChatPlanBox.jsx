import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api";
import { brl, fmtDate, todayISO, addMonths } from "@/components/gestao/shared";
import { ChatDiscount } from "@/components/gestao/ChatDiscount";
import { ChatReceiptBox } from "@/components/gestao/ChatReceiptBox";
import { ProofPicker, ProofButton, uploadProof } from "@/components/gestao/ProofButton";

const PERIOD = (plan = "") => { const n = plan.toLowerCase(); return n.includes("anual") ? 12 : n.includes("semestr") ? 6 : n.includes("trimestr") ? 3 : n.includes("bimestr") ? 2 : 1; };

// Plan + due date inside the chat's Gestão card, with a one-tap "dar baixa" on the open monthly charge.
export function ChatPlanBox({ client, charge, onPaid, conversationId }) {
  const p = client.plan || {};
  const [methods, setMethods] = useState([]);
  const [method, setMethod] = useState("");
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState(null);
  const [file, setFile] = useState(null);
  useEffect(() => { api.get("/gestao/payment-methods").then((r) => setMethods(r.data)).catch(() => {}); }, []);
  useEffect(() => { setMethod(["Assinatura", "Parcelamento"].includes(p.payment_method) ? "PIX" : p.payment_method || "PIX"); }, [p.payment_method, charge?.id]);
  if (!p.plan && !p.server && !charge && !paid) return null;
  const late = charge && charge.due_date < todayISO();
  const pay = async () => {
    setBusy(true);
    try {
      await api.post(`/gestao/receivables/${charge.id}/pay`, { paid_date: todayISO(), method });
      const proof = file ? await uploadProof(charge.id, file).then((r) => { setFile(null); return r.data; }).catch(() => { toast.error("Baixa feita, mas o comprovante não foi anexado. Anexe abaixo."); return null; }) : null;
      toast.success("Baixa registrada. O próximo vencimento já foi criado.");
      const [y, mo] = addMonths(charge.due_date, PERIOD(p.plan)).split("-").map(Number);
      const day = Math.min(p.due_day || Number(charge.due_date.slice(8)), new Date(y, mo, 0).getDate());
      const next = fmtDate(`${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
      const fallback = `Olá, ${client.name.split(" ")[0]}! Recebemos seu pagamento de ${brl(charge.amount_cents)}${p.plan ? ` referente ao plano ${p.plan}` : ""}. Obrigado!\nPróximo vencimento: ${next}.`;
      const tpl = await api.get(`/gestao/receivables/${charge.id}/receipt-text`).then((r) => r.data).catch(() => ({ text: fallback, media: null }));
      setPaid({ id: charge.id, conversationId, message: tpl.text, media: tpl.media, proof });
      onPaid();
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível dar baixa"); }
    finally { setBusy(false); }
  };
  return (
    <div data-testid="chat-gestao-plan" className="mt-3 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
      <p className="text-xs"><span className="font-semibold">{p.plan || "Plano"}</span>{p.server && <span className="text-slate-400"> · {p.server}</span>}{p.value_cents != null && <span className="text-slate-400"> · {brl(p.value_cents)}</span>}</p>
      {p.due_date && <p data-testid="chat-gestao-plan-due" className={`text-[11px] mt-0.5 ${p.due_date < todayISO() ? "text-rose-300" : "text-emerald-300/90"}`}>Vencimento {fmtDate(p.due_date)}</p>}
      {charge ? (
        <div className="mt-2 flex items-center gap-1.5">
          <select data-testid="chat-gestao-pay-method" value={method} onChange={(e) => setMethod(e.target.value)}
            className="h-8 flex-1 min-w-0 rounded-md bg-[#0B0E14] border border-white/[0.08] px-1.5 text-[11px]">
            {[...new Set([method, ...methods])].filter((m) => m && !["Assinatura", "Parcelamento"].includes(m)).map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <button type="button" data-testid="chat-gestao-pay" disabled={busy} onClick={pay}
            className={`h-8 shrink-0 rounded-md px-2.5 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50 ${late ? "bg-rose-500 text-white hover:bg-rose-400" : "bg-emerald-500 text-emerald-950 hover:bg-emerald-400"}`}>
            <CheckCircle2 className="h-3.5 w-3.5" /> Dar baixa {brl(charge.amount_cents)}
          </button>
        </div>
      ) : null}
      {charge && !paid && <div className="mt-1.5"><ProofPicker file={file} setFile={setFile} testId="chat-gestao-proof" /></div>}
      {charge ? null : paid ? null : <p className="text-[10px] text-slate-500 mt-1">{p.billing ? "Sem mensalidade em aberto" : "Cobrança automática desligada"}</p>}
      {p.billing && !paid && <ChatDiscount client={client} charge={charge} onDone={onPaid} />}
      {paid && (
        <div data-testid="chat-gestao-paid-proof" className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
          <span>{paid.proof ? "Comprovante salvo na baixa:" : "Anexar comprovante desta baixa:"}</span>
          <ProofButton rec={{ id: paid.id, proof: paid.proof }} onDone={(proof) => setPaid((x) => ({ ...x, proof }))} />
        </div>
      )}
      {paid && <ChatReceiptBox paid={paid} onClose={() => setPaid(null)} />}
    </div>
  );
}
