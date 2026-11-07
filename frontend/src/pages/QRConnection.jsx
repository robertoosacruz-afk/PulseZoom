import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QrCode, RefreshCw, CheckCircle2, Smartphone, BatteryMedium, Phone, PlugZap, Unplug, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

function QrSvg({ data }) {
  // Deterministic "QR-like" matrix from the string (purely visual mock)
  const size = 29;
  const cells = Array.from({ length: size * size }, (_, i) => {
    const code = (data.charCodeAt(i % data.length) * (i + 7)) % 7;
    return code < 3;
  });
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="w-56 h-56 sm:w-64 sm:h-64">
      <rect width={size} height={size} fill="#F8FAFC" />
      {cells.map((on, idx) =>
        on ? <rect key={idx} x={idx % size} y={Math.floor(idx / size)} width="1" height="1" fill="#0A0D14" /> : null
      )}
      {/* finder patterns */}
      {[[0, 0], [size - 7, 0], [0, size - 7]].map(([x, y], i) => (
        <g key={i}>
          <rect x={x} y={y} width="7" height="7" fill="#0A0D14" />
          <rect x={x + 1} y={y + 1} width="5" height="5" fill="#F8FAFC" />
          <rect x={x + 2} y={y + 2} width="3" height="3" fill="#10B981" />
        </g>
      ))}
    </svg>
  );
}

export default function QRConnection() {
  const [state, setState] = useState({ status: "disconnected" });
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    const r = await api.get("/whatsapp/connection");
    setState(r.data);
  };
  useEffect(() => { refresh(); }, []);

  const generateQr = async () => {
    setLoading(true);
    try {
      await api.post("/whatsapp/qr/generate");
      await refresh();
      toast.success("Novo QR Code gerado");
    } finally { setLoading(false); }
  };

  const simulateConnect = async () => {
    await api.post("/whatsapp/connect");
    await refresh();
    toast.success("WhatsApp conectado com sucesso!");
  };
  const disconnect = async () => {
    await api.post("/whatsapp/disconnect");
    await refresh();
    toast("Conexão encerrada");
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 sm:px-10 py-10">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Integração WhatsApp</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Conectar número da empresa</h1>
            <p className="text-sm text-slate-400 mt-2 max-w-xl">
              Escaneie o QR Code com o WhatsApp do número oficial da empresa. Após conectado, todas as conversas
              chegam no inbox compartilhado da sua equipe.
            </p>
          </div>
          <Badge variant="outline" className="bg-amber-500/10 border-amber-500/30 text-amber-300 py-1.5 px-3 rounded-full">
            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" /> Integração não oficial — configure o bridge manualmente
          </Badge>
        </div>

        <div className="mt-8 grid lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-6 sm:p-8">
            <AnimatePresence mode="wait">
              {state.status === "connected" ? (
                <motion.div key="connected" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center text-center py-6">
                  <div className="h-20 w-20 rounded-full bg-emerald-500/15 grid place-items-center pulse-dot">
                    <CheckCircle2 className="h-10 w-10 text-emerald-400" />
                  </div>
                  <h2 className="mt-5 text-2xl font-bold">WhatsApp Conectado</h2>
                  <p className="text-sm text-slate-400 mt-1">Todas as mensagens agora chegam no inbox da equipe.</p>
                  <div className="mt-6 grid sm:grid-cols-3 gap-3 w-full max-w-lg">
                    <InfoPill icon={<Phone className="h-3.5 w-3.5" />} label="Número" value={state.phone} />
                    <InfoPill icon={<Smartphone className="h-3.5 w-3.5" />} label="Aparelho" value={state.device} />
                    <InfoPill icon={<BatteryMedium className="h-3.5 w-3.5" />} label="Bateria" value={`${state.battery}%`} />
                  </div>
                  <Button data-testid="disconnect-btn" variant="outline" onClick={disconnect}
                    className="mt-7 border-rose-500/40 text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 bg-transparent">
                    <Unplug className="h-4 w-4 mr-2" /> Desconectar número
                  </Button>
                </motion.div>
              ) : (
                <motion.div key="qr" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center text-center py-2">
                  <div className="p-3 rounded-2xl bg-white shadow-xl">
                    {state.qr_code ? (
                      <QrSvg data={state.qr_code} />
                    ) : (
                      <div className="w-56 h-56 sm:w-64 sm:h-64 grid place-items-center bg-slate-100 rounded-lg">
                        <QrCode className="h-16 w-16 text-slate-300" />
                      </div>
                    )}
                  </div>
                  <p className="mt-5 text-sm text-slate-300">
                    {state.status === "waiting_qr" ? "Aguardando leitura do QR Code…" : "Clique em “Gerar QR Code” para iniciar."}
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <Button data-testid="generate-qr-btn" onClick={generateQr} disabled={loading}
                      className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
                      <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
                      {state.qr_code ? "Gerar novo QR" : "Gerar QR Code"}
                    </Button>
                    {state.qr_code && (
                      <Button data-testid="simulate-connect-btn" variant="outline" onClick={simulateConnect}
                        className="bg-transparent border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200">
                        <PlugZap className="h-4 w-4 mr-2" /> Simular leitura (demo)
                      </Button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <aside className="lg:col-span-2 bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-6">
            <h3 className="text-base font-semibold">Como conectar</h3>
            <ol className="mt-4 space-y-3 text-sm text-slate-300">
              {[
                "Abra o WhatsApp no celular do número da empresa.",
                "Toque em Configurações → Aparelhos conectados.",
                "Toque em Conectar um aparelho.",
                "Aponte a câmera para esse QR Code.",
                "Pronto — toda a equipe começa a atender.",
              ].map((t, i) => (
                <li key={i} className="flex gap-3">
                  <span className="shrink-0 h-6 w-6 rounded-full bg-emerald-500/15 text-emerald-300 grid place-items-center text-xs font-bold">{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
            <div className="mt-6 text-xs text-slate-500 leading-relaxed border-t border-white/[0.06] pt-4">
              Esta é a interface e o backend de atendimento. Para capturar o QR e as mensagens reais do WhatsApp,
              conecte um bridge compatível (ex.: whatsapp-web.js ou Baileys) aos endpoints <code className="text-emerald-300">/api/whatsapp/*</code> e <code className="text-emerald-300">/api/conversations/simulate</code>.
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

const InfoPill = ({ icon, label, value }) => (
  <div className="bg-[#1A2130] border border-white/[0.06] rounded-xl p-3 text-left">
    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400">{icon}{label}</div>
    <p className="text-sm font-semibold mt-1 truncate">{value || "—"}</p>
  </div>
);
