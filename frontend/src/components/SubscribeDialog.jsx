import { useEffect, useRef, useState } from "react";
import { CreditCard, QrCode, Copy, Loader2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { startCheckout } from "@/pages/saas/SignupThanks";

const brl = (c) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// "Assinar agora": card (monthly subscription) or PIX (one month, released automatically once paid).
export function SubscribeDialog({ open, onOpenChange, companyId }) {
  const [pix, setPix] = useState(null);
  const [busy, setBusy] = useState("");
  const [paid, setPaid] = useState(false);
  const timer = useRef(null);
  useEffect(() => { if (!open) { setPix(null); setBusy(""); setPaid(false); clearInterval(timer.current); } }, [open]);
  useEffect(() => () => clearInterval(timer.current), []);
  const card = () => { setBusy("card"); startCheckout(companyId).catch(() => setBusy("")); };
  const startPix = async () => {
    setBusy("pix");
    try {
      const r = await api.post(`/signup/company/${companyId}/pix`);
      setPix(r.data);
      timer.current = setInterval(async () => {
        try {
          const s = await api.get(`/signup/company/${companyId}/pix/${r.data.payment_id}`);
          if (s.data.status === "approved") {
            clearInterval(timer.current); setPaid(true); toast.success("Pagamento aprovado! Liberando seu acesso…");
            setTimeout(() => window.location.reload(), 2500);
          }
        } catch { /* keeps polling */ }
      }, 5000);
    } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível gerar o PIX. Tente de novo."); }
    finally { setBusy(""); }
  };
  const copy = () => { navigator.clipboard.writeText(pix.qr_code); toast.success("Código PIX copiado"); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="subscribe-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-sm">
        <DialogHeader><DialogTitle>Como você quer pagar?</DialogTitle></DialogHeader>
        {!pix ? (
          <div className="space-y-2">
            <button type="button" data-testid="subscribe-pix-btn" onClick={startPix} disabled={!!busy}
              className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-left hover:bg-emerald-500/15 transition-colors flex gap-3 items-center">
              {busy === "pix" ? <Loader2 className="h-5 w-5 animate-spin text-emerald-300" /> : <QrCode className="h-5 w-5 text-emerald-300" />}
              <span><b className="block text-sm">PIX</b><span className="text-[11px] text-slate-400">Paga 1 mês. Liberação automática assim que o pagamento cair.</span></span>
            </button>
            <button type="button" data-testid="subscribe-card-btn" onClick={card} disabled={!!busy}
              className="w-full rounded-xl border border-white/[0.1] p-3 text-left hover:bg-white/[0.04] transition-colors flex gap-3 items-center">
              {busy === "card" ? <Loader2 className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5 text-slate-300" />}
              <span><b className="block text-sm">Cartão de crédito</b><span className="text-[11px] text-slate-400">Assinatura mensal no Mercado Pago, cobrada todo mês.</span></span>
            </button>
          </div>
        ) : paid ? (
          <div data-testid="subscribe-pix-paid" className="text-center py-6 space-y-2"><CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" /><p className="font-semibold">Pagamento aprovado!</p><p className="text-xs text-slate-400">Seu acesso está sendo liberado.</p></div>
        ) : (
          <div data-testid="subscribe-pix-box" className="space-y-3 text-center">
            <p className="text-sm">Pague <b data-testid="subscribe-pix-amount">{brl(pix.amount_cents)}</b> pelo app do seu banco</p>
            {pix.qr_code_base64 && <img data-testid="subscribe-pix-qr" src={`data:image/png;base64,${pix.qr_code_base64}`} alt="QR Code PIX" className="mx-auto w-52 h-52 rounded-lg bg-white p-2" />}
            <button type="button" data-testid="subscribe-pix-copy" onClick={copy} className="w-full h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-emerald-950 text-sm font-bold inline-flex items-center justify-center gap-2"><Copy className="h-4 w-4" /> Copiar código PIX</button>
            <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" /> Aguardando o pagamento… o código vale 30 minutos.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
