import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { BarChart2, Clock, CheckCircle2, Inbox, TrendingUp } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

export default function Metrics() {
  const [data, setData] = useState(null);
  useEffect(() => { api.get("/metrics/overview").then((r) => setData(r.data)); }, []);
  if (!data) return <div className="p-10 text-slate-400 text-sm">Carregando métricas…</div>;

  const cards = [
    { label: "Total de Atendimentos", value: data.total, icon: Inbox, color: "text-cyan-400" },
    { label: "Tempo Médio 1ª Resposta", value: `${data.avg_first_response_min} min`, icon: Clock, color: "text-amber-400" },
    { label: "Em Atendimento", value: data.in_progress, icon: TrendingUp, color: "text-fuchsia-400" },
    { label: "Taxa de Resolução", value: `${data.resolution_rate}%`, icon: CheckCircle2, color: "text-emerald-400" },
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 sm:px-10 py-10">
        <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Relatórios</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Métricas e desempenho</h1>
        <p className="text-sm text-slate-400 mt-2">Visão geral da operação de atendimento da sua equipe.</p>

        <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map((c) => (
            <div key={c.label} data-testid={`metric-${c.label}`} className="bg-[#111622]/90 border border-white/[0.08] rounded-xl p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400 uppercase tracking-wider">{c.label}</p>
                <c.icon className={`h-4 w-4 ${c.color}`} />
              </div>
              <p className="mt-3 text-3xl font-extrabold tracking-tight">{c.value}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-[#111622]/90 border border-white/[0.08] rounded-xl p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold">Horários de pico de mensagens</h3>
              <BarChart2 className="h-4 w-4 text-slate-500" />
            </div>
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={data.peak_hours}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="hour" stroke="#64748B" fontSize={11} tickLine={false} />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} />
                  <Tooltip contentStyle={{ background: "#111622", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, color: "#F8FAFC" }} />
                  <Bar dataKey="count" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#111622]/90 border border-white/[0.08] rounded-xl p-6">
            <h3 className="font-semibold mb-5">Atendimentos por atendente</h3>
            <div className="space-y-3">
              {data.by_agent.length === 0 && <p className="text-xs text-slate-500">Nenhum dado ainda.</p>}
              {data.by_agent.map((a) => {
                const max = Math.max(...data.by_agent.map((x) => x.count), 1);
                return (
                  <div key={a.name}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-slate-300 truncate">{a.name}</span>
                      <span className="text-emerald-400 font-mono">{a.count}</span>
                    </div>
                    <div className="h-1.5 bg-white/[0.05] rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400" style={{ width: `${(a.count / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
