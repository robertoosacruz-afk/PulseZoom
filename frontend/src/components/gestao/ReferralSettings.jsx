import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Gift, Check } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { brl, centsInput, toCents } from "@/components/gestao/shared";

const inp = "h-9 w-28 rounded-md bg-[#0B0E14] border border-white/[0.08] px-2 text-sm";

// Automatic referral discount (value by the referrer's screens) + bonus Pix reminder every N referrals.
export function ReferralSettings() {
  const [cfg, setCfg] = useState(null);
  const [v, setV] = useState({});
  const [bonus, setBonus] = useState([]);
  const loadBonus = () => api.get("/gestao/referral-bonuses").then((r) => setBonus(r.data)).catch(() => {});
  useEffect(() => {
    api.get("/gestao/referral-settings").then((r) => {
      setCfg(r.data);
      setV({ one: r.data.cents ? centsInput(r.data.cents) : "", multi: r.data.cents_multi ? centsInput(r.data.cents_multi) : "", every: String(r.data.bonus_every ?? 3), bonus: centsInput(r.data.bonus_cents ?? 5000), notify: r.data.notify ?? true, text: r.data.notify_text || "", invite: r.data.invite_text || "" });
    }).catch(() => {});
    loadBonus();
  }, []);
  if (!cfg) return null;
  const save = async (enabled = cfg.enabled) => {
    const body = { enabled, cents: toCents(v.one) || 0, cents_multi: toCents(v.multi) || 0, bonus_every: Number(v.every) || 0, bonus_cents: toCents(v.bonus) || 0, notify: v.notify, notify_text: v.text, invite_text: v.invite };
    try { setCfg((await api.put("/gestao/referral-settings", body)).data); toast.success("Indicação automática salva"); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível salvar"); }
  };
  const paid = (b) => api.post(`/gestao/referral-bonuses/${b.id}/paid`).then(() => { toast.success("Pix marcado como pago"); loadBonus(); }).catch((e) => toast.error(e.response?.data?.detail || "Não foi possível marcar"));
  const field = (k, label, testId, extra = {}) => (
    <label className="text-[11px] text-slate-400 flex flex-col gap-1">{label}
      <input data-testid={testId} inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={inp} {...extra} /></label>
  );
  const pending = bonus.filter((b) => b.status === "pending");
  return (
    <section data-testid="gfin-referral" className="mt-3 rounded-xl border border-white/[0.07] bg-[#111622]/80 p-4">
      <div className="flex items-center gap-2">
        <Gift className="h-4 w-4 text-amber-300" />
        <p className="font-semibold text-sm flex-1">Indicação automática</p>
        <Switch data-testid="gfin-referral-toggle" checked={cfg.enabled} onCheckedChange={(e) => save(e)} />
      </div>
      <p className="text-xs text-slate-400 mt-1">Ao cadastrar o cliente indicado, quem indicou ("Indicado por") ganha o desconto sozinho; se cobrir a mensalidade inteira, ela já recebe a baixa. O valor depende das telas do plano de quem indicou.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {field("one", "Desconto · 1 tela", "gfin-referral-value", { placeholder: "ex.: 35,00" })}
        {field("multi", "Desconto · 2 ou mais telas", "gfin-referral-multi", { placeholder: "ex.: 30,00" })}
        {field("every", "Bônus a cada (indicações)", "gfin-referral-every", { inputMode: "numeric" })}
        {field("bonus", "Pix de bônus", "gfin-referral-bonus")}
        <button type="button" data-testid="gfin-referral-save" onClick={() => save()} className="h-9 px-3 rounded-md bg-white/10 hover:bg-white/15 text-xs">Salvar</button>
      </div>
      {!cfg.cents_multi && cfg.cents > 0 && <p data-testid="gfin-referral-multi-warn" className="mt-2 text-[11px] text-amber-300">"2 ou mais telas" está vazio: hoje todos ganham {brl(cfg.cents)}. Digite o valor e clique em Salvar.</p>}
      <div data-testid="gfin-referral-notify-box" className="mt-3 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3 space-y-2">
        <label className="flex items-center justify-between gap-3 text-xs text-slate-300">Avisar no WhatsApp quem indicou quando a indicação pagar a mensalidade dele
          <Switch data-testid="gfin-referral-notify" className="data-[state=unchecked]:bg-slate-600" checked={v.notify} onCheckedChange={(n) => setV({ ...v, notify: n })} /></label>
        {v.notify && <>
          <textarea data-testid="gfin-referral-notify-text" rows={5} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })}
            className="w-full rounded-md bg-[#0B0E14] border border-white/[0.08] p-2 text-xs" />
          <p className="text-[10px] text-slate-500">Use {"{nome}"}, {"{indicado}"}, {"{vencimento}"} e {"{empresa}"}. Clique em Salvar acima para gravar.</p>
        </>}
      </div>
      <div data-testid="gfin-referral-invite-box" className="mt-3 rounded-lg border border-white/[0.06] bg-white/[0.02] p-3 space-y-2">
        <p className="text-xs text-slate-300">Convite de indicação (botão "Convidar para indicar" no chat)</p>
        <textarea data-testid="gfin-referral-invite-text" rows={5} value={v.invite || ""} onChange={(e) => setV({ ...v, invite: e.target.value })}
          className="w-full rounded-md bg-[#0B0E14] border border-white/[0.08] p-2 text-xs" />
        <p className="text-[10px] text-slate-500">Use {"{nome}"}, {"{nome_completo}"}, {"{desconto}"}, {"{bonus}"}, {"{a_cada}"} e {"{empresa}"}. Clique em Salvar acima para gravar.</p>
      </div>
      <p className="text-[11px] text-slate-500 mt-2">Ao chegar no número de indicações, aparece aqui o lembrete do Pix de bônus e vai um WhatsApp para o número do "Resumo diário".</p>
      {pending.length > 0 && (
        <ul data-testid="gfin-referral-bonuses" className="mt-3 space-y-1.5">
          {pending.map((b) => (
            <li key={b.id} data-testid={`gfin-bonus-${b.id}`} className="flex items-center gap-2 rounded-md border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 text-xs">
              <span className="flex-1"><b>{b.client_name}</b> chegou a {b.referrals} indicações · entregar Pix de {brl(b.cents)}</span>
              <button type="button" data-testid={`gfin-bonus-paid-${b.id}`} onClick={() => paid(b)} className="h-7 px-2 rounded-md bg-emerald-500 text-emerald-950 font-semibold flex items-center gap-1"><Check className="h-3.5 w-3.5" /> Pix pago</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
