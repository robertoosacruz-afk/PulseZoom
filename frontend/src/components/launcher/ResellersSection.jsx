import { useEffect, useState } from "react";
import { Plus, Trash2, Send } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { inputCls } from "@/components/launcher/shared";

const PLAN = { annual: "Anual", two_years: "2 anos" };

// Revendas da Launcher: cadastro, enviar/recolher créditos; recarga da carteira (admin).
export function ResellersSection({ resellers, isAdmin, onChanged }) {
  const [name, setName] = useState("");
  const [qty, setQty] = useState({});
  const run = async (fn, ok) => { try { await fn(); toast.success(ok); onChanged(); } catch (e) { toast.error(e.response?.data?.detail || "Não foi possível"); } };
  const send = (r, plan, sign) => run(() => api.post(`/launcher/resellers/${r.id}/credits`, { plan, qty: sign * (parseInt(qty[`${r.id}${plan}`], 10) || 1) }), sign > 0 ? "Créditos enviados" : "Créditos recolhidos");
  return (
    <section data-testid="lb-section-resellers" className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4 space-y-3">
      <h2 className="text-base md:text-lg font-bold">Gerenciar revendas</h2>
      {isAdmin && <Recharge onDone={onChanged} />}
      <div className="flex gap-2">
        <input data-testid="lb-reseller-name" className={inputCls} placeholder="Nome da revenda" value={name} onChange={(e) => setName(e.target.value)} />
        <Button data-testid="lb-reseller-add" size="sm" onClick={() => run(() => api.post("/launcher/resellers", { name }), "Revenda cadastrada").then(() => setName(""))} className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 h-9"><Plus className="h-4 w-4" /></Button>
      </div>
      {resellers.map((r) => (
        <div key={r.id} data-testid={`lb-reseller-${r.id}`} className="rounded-xl border border-white/[0.06] bg-[#0A0D14] p-3 space-y-2">
          <div className="flex items-center justify-between"><p className="text-sm font-semibold">{r.name} <span className="text-[11px] text-slate-500 font-normal">· {r.devices} aparelho(s)</span></p>
            <button data-testid={`lb-reseller-delete-${r.id}`} onClick={() => window.confirm(`Excluir a revenda ${r.name}?`) && run(() => api.delete(`/launcher/resellers/${r.id}`), "Revenda excluída")} className="p-1 text-slate-500 hover:text-rose-400"><Trash2 className="h-4 w-4" /></button></div>
          {Object.entries(PLAN).map(([plan, label]) => (
            <div key={plan} className="flex items-center gap-2 text-xs">
              <span className="w-28 text-slate-400">{label}: <b data-testid={`lb-reseller-${plan}-${r.id}`} className="text-emerald-300">{r[plan] || 0}</b></span>
              <input data-testid={`lb-reseller-qty-${plan}-${r.id}`} type="number" min="1" className={`${inputCls} w-20 h-8`} placeholder="1" value={qty[`${r.id}${plan}`] || ""} onChange={(e) => setQty({ ...qty, [`${r.id}${plan}`]: e.target.value })} />
              <Button data-testid={`lb-reseller-send-${plan}-${r.id}`} size="sm" variant="outline" onClick={() => send(r, plan, 1)} className="h-8 border-white/10 bg-transparent text-xs"><Send className="h-3 w-3 mr-1" /> Enviar</Button>
              <Button data-testid={`lb-reseller-take-${plan}-${r.id}`} size="sm" variant="ghost" onClick={() => send(r, plan, -1)} className="h-8 text-xs text-slate-400">Recolher</Button>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function Recharge({ onDone }) {
  const [plan, setPlan] = useState("annual");
  const [n, setN] = useState("");
  const go = async () => {
    try { await api.post("/launcher/credits", { plan, qty: parseInt(n, 10) || 0 }); toast.success("Recarga lançada"); setN(""); onDone(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível"); }
  };
  return (
    <div data-testid="lb-recharge" className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-400/20 bg-sky-400/[0.04] p-3 text-xs">
      <span className="text-slate-300">Lançar recarga na minha carteira:</span>
      <select data-testid="lb-recharge-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className="h-8 rounded-md bg-[#0A0D14] border border-white/[0.08] px-2"><option value="annual">Anual</option><option value="two_years">2 anos</option></select>
      <input data-testid="lb-recharge-qty" type="number" className={`${inputCls} w-24 h-8`} placeholder="Qtd. (+/-)" value={n} onChange={(e) => setN(e.target.value)} />
      <Button data-testid="lb-recharge-save" size="sm" onClick={go} className="h-8 bg-sky-500 hover:bg-sky-400 text-sky-950">Lançar</Button>
    </div>
  );
}

export function LogsSection() {
  const [kind, setKind] = useState("");
  const [rows, setRows] = useState([]);
  useEffect(() => { api.get("/launcher/logs", { params: { kind } }).then((r) => setRows(r.data)).catch(() => setRows([])); }, [kind]);
  return (
    <section data-testid="lb-section-logs" className="rounded-2xl border border-white/[0.07] bg-[#0E121B] p-4 space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {[["", "Logs gerais"], ["sent", "Créditos enviados"], ["recharges", "Recargas feitas"]].map(([k, l]) => (
          <button key={k} data-testid={`lb-logs-${k || "all"}`} onClick={() => setKind(k)} className={`px-3 py-1 rounded-full text-xs border ${kind === k ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-white/[0.08] text-slate-400"}`}>{l}</button>
        ))}
      </div>
      <div className="divide-y divide-white/[0.05]">
        {rows.map((r) => (
          <div key={r.id} data-testid={`lb-log-${r.id}`} className="py-2 text-xs flex gap-3">
            <span className="text-slate-500 w-32 shrink-0">{new Date(r.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
            <span className="text-emerald-300 w-28 shrink-0">{r.action}</span><span className="flex-1">{r.detail}</span><span className="text-slate-500">{r.by}</span>
          </div>
        ))}
        {rows.length === 0 && <p className="text-xs text-slate-600 py-2">Sem registros.</p>}
      </div>
    </section>
  );
}
