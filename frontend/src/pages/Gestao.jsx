import { useEffect, useState } from "react";
import { AppAlerts } from "@/components/gestao/AppAlerts";
import { Link } from "react-router-dom";
import { Eye, EyeOff, ShoppingCart, Users, Package, Wallet, ChevronRight, FileText, Landmark, Receipt, Upload } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { NewClientsGoal } from "@/components/gestao/NewClientsGoal";
import { useAuth } from "@/context/AuthContext";
import { brl, monthLabel, MONTHS } from "@/components/gestao/shared";

const Tile = ({ to, icon: Icon, label, count, badge, hint, testId, delay }) => (
  <Link to={to} data-testid={testId} style={{ animationDelay: `${delay}ms` }}
    className="gestao-tile group relative rounded-2xl border border-white/[0.07] bg-[#111622]/90 p-4 sm:p-5 min-h-[120px] flex flex-col justify-between hover:border-emerald-500/40 hover:bg-[#131a28] transition-colors">
    {badge > 0 && <span data-testid={`${testId}-badge`} className="absolute -top-2 -right-2 min-w-[24px] h-6 px-1.5 rounded-full bg-rose-500 text-white text-xs font-bold grid place-items-center shadow-lg">{badge}</span>}
    <div className="h-11 w-11 rounded-xl bg-emerald-500/10 grid place-items-center group-hover:bg-emerald-500/20 transition-colors">
      <Icon className="h-5 w-5 text-emerald-400" />
    </div>
    <div className="flex items-end justify-between gap-2 mt-3">
      <div>
        <p className="text-sm font-semibold">{label}</p>
        {hint && <p data-testid={`${testId}-hint`} className="text-xs text-slate-400">{hint}</p>}
        {count !== undefined && <p data-testid={`${testId}-count`} className="text-xs text-slate-400 tabular-nums">{count} {count === 1 ? "cadastro" : "cadastros"}</p>}
      </div>
      <ChevronRight className="h-4 w-4 text-slate-600 group-hover:text-emerald-300 group-hover:translate-x-0.5 transition-transform" />
    </div>
  </Link>
);

const MonthTick = ({ x, y, payload }) => (
  <g transform={`translate(${x},${y})`}>
    <text dy={12} textAnchor="middle" fill="#94a3b8" fontSize={11}>{MONTHS[Number(payload.value.slice(5, 7)) - 1]}</text>
    <text dy={25} textAnchor="middle" fill="#475569" fontSize={9}>{payload.value.slice(0, 4)}</text>
  </g>
);

const LEGEND = [["#10b981", "Clientes novos"], ["#f43f5e", "Cancelamentos"], ["#38bdf8", "Mensalidades"]];

function SalesChart({ data }) {
  const rows = data.map((d) => ({ name: d.month, n: d.new_clients || 0, c: d.client_cancels || 0, p: (d.plans_cents || 0) / 100, lost: d.lost_cents || 0 }));
  const plans = data.reduce((t, d) => t + (d.plans_cents || 0), 0);
  const novos = data.reduce((t, d) => t + (d.new_clients || 0), 0);
  const cancels = data.reduce((t, d) => t + (d.client_cancels || 0), 0);
  const cur = rows[rows.length - 1] || {};
  const fmt = (v, key, item) => (key === "p" ? [brl(Math.round(v * 100)), "Mensalidades recebidas"]
    : key === "n" ? [v, "Clientes novos"] : [`${v}${item.payload.lost ? ` (${brl(item.payload.lost)}/mês)` : ""}`, "Cancelamentos"]);
  return (
    <div data-testid="gestao-chart" className="rounded-2xl border border-white/[0.07] bg-[#111622]/90 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm font-semibold">Clientes novos, cancelamentos e mensalidades · últimos 12 meses</p>
          <p data-testid="gestao-chart-month" className="text-xs mt-1"><span className="text-emerald-300 font-semibold">Este mês: {cur.n} novo(s)</span> · <span className="text-rose-300 font-semibold">{cur.c} cancelamento(s)</span> · <span className={cur.n - cur.c >= 0 ? "text-emerald-300" : "text-rose-300"}>saldo {cur.n - cur.c >= 0 ? "+" : ""}{cur.n - cur.c}</span></p>
          <p data-testid="gestao-chart-totals" className="text-[11px] text-slate-400 mt-0.5">12 meses: {novos} novos · {cancels} cancelados · Mensalidades {brl(plans)}</p>
        </div>
        <div className="flex gap-3">{LEGEND.map(([c, l]) => <span key={l} className="flex items-center gap-1.5 text-[11px] text-slate-400"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}</div>
      </div>
      <div className="h-56 mt-3">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} barGap={2}>
            <XAxis dataKey="name" tick={<MonthTick />} height={34} axisLine={false} tickLine={false} interval={0} />
            <YAxis yAxisId="q" hide allowDecimals={false} />
            <YAxis yAxisId="r" hide orientation="right" />
            <Tooltip cursor={{ fill: "rgba(255,255,255,0.03)" }} labelFormatter={(m) => monthLabel(m)} formatter={fmt}
              contentStyle={{ background: "#0A0D14", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, fontSize: 12 }} />
            <Bar yAxisId="q" dataKey="n" fill="#10b981" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="q" dataKey="c" fill="#f43f5e" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="r" dataKey="p" fill="#38bdf8" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function Gestao() {
  const { user } = useAuth();
  const [s, setS] = useState(null);
  const [hide, setHide] = useState(() => localStorage.getItem("pz_gestao_hide") === "1");
  useEffect(() => { api.get("/gestao/summary").then((r) => setS(r.data)); }, []);
  const toggle = () => { localStorage.setItem("pz_gestao_hide", hide ? "0" : "1"); setHide(!hide); };
  return (
    <div data-testid="gestao-dashboard" className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Gestão</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Olá, {(user?.name || user?.email || "").split(" ")[0]}</h1>
          </div>
          <Link to="/gestao/importar" data-testid="gestao-import-link" className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors">
            <Upload className="h-3.5 w-3.5" /> Importar backup
          </Link>
        </div>
        <div className="mt-5 rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.12] to-transparent p-5 sm:p-6">
          <p className="text-xs text-slate-300">Total vendido em {s ? monthLabel(s.month) : "…"}</p>
          <div className="flex items-center gap-3 mt-1">
            <p data-testid="gestao-month-total" className="text-3xl sm:text-4xl font-extrabold tabular-nums">{s ? (hide ? "R$ •••••" : brl(s.month_total_cents)) : "…"}</p>
            <button type="button" data-testid="gestao-toggle-total" onClick={toggle} title={hide ? "Mostrar valor" : "Esconder valor"} className="text-slate-400 hover:text-white">
              {hide ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
            </button>
          </div>
          {s && <p className="text-xs text-slate-400 mt-1">{s.month_sales} {s.month_sales === 1 ? "venda" : "vendas"} no mês · <span data-testid="gestao-month-plans">{hide ? "•••" : brl(s.month_plans_cents || 0)} em mensalidades</span> · <span data-testid="gestao-month-cancels">{s.month_client_cancels || 0} cancelamento(s)</span> · {hide ? "•••" : brl(s.open_cents)} a receber · lucro <span data-testid="gestao-profit" className={s.profit_month_cents >= 0 ? "text-emerald-300" : "text-rose-300"}>{hide ? "•••" : brl(s.profit_month_cents)}</span></p>}
        </div>
        <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Tile to="/gestao/clientes" icon={Users} label="Clientes" count={s?.clients} testId="gestao-tile-clientes" delay={0} />
          <Tile to="/gestao/vendas" icon={ShoppingCart} label="Vendas" hint={s ? `${s.month_sales} no mês` : ""} testId="gestao-tile-vendas" delay={60} />
          <Tile to="/gestao/produtos" icon={Package} label="Produtos" count={s?.products} testId="gestao-tile-produtos" delay={120} />
          <Tile to="/gestao/orcamentos" icon={FileText} label="Orçamentos" badge={s?.quotes_open} hint={s ? `${s.quotes_open} em aberto` : ""} testId="gestao-tile-orcamentos" delay={180} />
          <Tile to="/gestao/financeiro" icon={Wallet} label="Financeiro" badge={s?.open_count} hint={s ? `${s.open_count} parcelas em aberto` : ""} testId="gestao-tile-financeiro" delay={240} />
          <Tile to="/gestao/caixa" icon={Landmark} label="Caixa" hint={s ? (s.cash_open ? "Aberto" : "Fechado") : ""} testId="gestao-tile-caixa" delay={300} />
          <Tile to="/gestao/despesas" icon={Receipt} label="Despesas e lucro" hint={s ? (hide ? "Lucro •••" : `Lucro ${brl(s.profit_month_cents)}`) : ""} testId="gestao-tile-despesas" delay={360} />
        </div>
        {s && <NewClientsGoal count={s.month_new_clients || 0} goal={s.new_clients_goal || 0} />}
        <AppAlerts />
        <div className="mt-5">{s && <SalesChart data={s.chart} />}</div>
      </div>
    </div>
  );
}
