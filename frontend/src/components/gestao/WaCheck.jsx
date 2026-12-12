import { useEffect, useState } from "react";
import { CheckCircle2, XCircle, Loader2, MessageCircle } from "lucide-react";
import { api } from "@/lib/api";

// Checks with WhatsApp (company number) whether the phone has an account.
export function WaCheck({ id, phone }) {
  const [st, setSt] = useState(null);
  useEffect(() => setSt(null), [phone]);
  if ((phone || "").replace(/\D/g, "").length < 8) return null;
  const check = async () => {
    setSt({ busy: true });
    try { setSt({ ok: (await api.post("/gestao/check-whatsapp", { phone })).data.on_whatsapp }); }
    catch (e) { setSt({ err: e.response?.data?.detail || "Não foi possível verificar" }); }
  };
  return (
    <div className="mt-1 flex items-center gap-2 text-[11px]">
      <button type="button" data-testid={`gclient-${id}-wa-check`} onClick={check} disabled={st?.busy}
        className="inline-flex items-center gap-1 text-slate-400 hover:text-emerald-300 transition-colors">
        {st?.busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessageCircle className="h-3 w-3" />} Verificar WhatsApp
      </button>
      {st && !st.busy && (
        <span data-testid={`gclient-${id}-wa-result`} className={st.ok ? "text-emerald-300 inline-flex items-center gap-1" : st.err ? "text-amber-300" : "text-rose-300 inline-flex items-center gap-1"}>
          {st.ok ? <><CheckCircle2 className="h-3 w-3" /> Tem WhatsApp</> : st.err ? st.err : <><XCircle className="h-3 w-3" /> Sem WhatsApp</>}
        </span>
      )}
    </div>
  );
}
