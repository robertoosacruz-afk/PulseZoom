import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QrCode, RefreshCw, CheckCircle2, Smartphone, Phone, Unplug, ShieldCheck, Loader2, CloudCheck } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import { StatusPoster } from "@/components/StatusPoster";

function QrImage({ src }) {
  return <img src={src} alt="QR Code do WhatsApp" data-testid="wa-qr-image" className="w-56 h-56 sm:w-64 sm:h-64 [image-rendering:pixelated]" />;
}

export default function QRConnection() {
  const [state, setState] = useState({ status: "disconnected" });
  const [loading, setLoading] = useState(false);
  const isAdmin = useAuth()?.user?.role === "admin";

  const refresh = async () => {
    const r = await api.get("/whatsapp/connection");
    setState(r.data);
  };
  useEffect(() => {
    refresh();
    const i = setInterval(refresh, 3000);
    return () => clearInterval(i);
  }, []);

  const generateQr = async () => {
    setLoading(true);
    try {
      await api.post("/whatsapp/start");
      toast.success("Gerando QR Code…");
      setTimeout(refresh, 1500);
    } catch {
      toast.error("Não foi possível iniciar a conexão");
    } finally { setLoading(false); }
  };

  const disconnect = async () => {
    try {
      await api.post("/whatsapp/logout");
      await refresh();
      toast("Número desconectado");
    } catch {
      toast.error("Não foi possível desconectar");
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 sm:px-10 py-10">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">Integração WhatsApp</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight mt-1">Conectar número da empresa</h1>
            <p className="text-sm text-slate-400 mt-2 max-w-xl">
              {state.status === "connected" || state.status === "reconnecting"
                ? "O número da empresa está conectado. Todas as conversas chegam no inbox compartilhado da sua equipe."
                : "Escaneie o QR Code com o WhatsApp do número oficial da empresa. Após conectado, todas as conversas chegam no inbox compartilhado da sua equipe."}
            </p>
          </div>
          <Badge variant="outline" className="bg-amber-500/10 border-amber-500/30 text-amber-300 py-1.5 px-3 rounded-full">
            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" /> Conexão não oficial — evite envios em massa
          </Badge>
        </div>

        {state.unavailable && (
          <div data-testid="wa-own-number-soon" className="mt-8 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-100">
            A conexão do WhatsApp próprio da sua empresa chega na próxima atualização. Enquanto isso, use a Gestão, os Clientes e as demais áreas normalmente.
          </div>
        )}
        <div className={`mt-8 grid lg:grid-cols-5 gap-6 ${state.unavailable ? "hidden" : ""}`}>
          <div className="lg:col-span-3 bg-[#111622]/90 border border-white/[0.08] rounded-2xl p-6 sm:p-8">
            <AnimatePresence mode="wait">
              {state.status === "connected" || state.status === "reconnecting" ? (
                <motion.div key="connected" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center text-center py-6">
                  <div className="h-20 w-20 rounded-full bg-emerald-500/15 grid place-items-center pulse-dot">
                    <CheckCircle2 className="h-10 w-10 text-emerald-400" />
                  </div>
                  <h2 data-testid="wa-connected-title" className="mt-5 text-2xl font-bold">{state.status === "reconnecting" ? "WhatsApp conectado — reconectando…" : "WhatsApp Conectado"}</h2>
                  <p className="text-sm text-slate-400 mt-1">
                    {state.status === "reconnecting"
                      ? "O número continua pareado. O sistema está restabelecendo a conexão sozinho, não precisa escanear de novo."
                      : "Todas as mensagens agora chegam no inbox da equipe."}
                  </p>
                  <div className="mt-6 grid sm:grid-cols-2 gap-3 w-full max-w-md">
                    <InfoPill icon={<Phone className="h-3.5 w-3.5" />} label="Número" value={state.phone} />
                    <InfoPill icon={<Smartphone className="h-3.5 w-3.5" />} label="Nome no WhatsApp" value={state.device} />
                  </div>
                  <p data-testid="wa-backup-status" className="mt-4 text-xs text-slate-400 flex items-center gap-1.5">
                    <CloudCheck className="h-3.5 w-3.5 text-emerald-400" />
                    {state.backup_at
                      ? `Conexão salva na nuvem às ${new Date(state.backup_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} — reconecta sozinha após reinício`
                      : "Salvando cópia da conexão na nuvem…"}
                  </p>
                  {isAdmin && (
                    <Button data-testid="disconnect-btn" variant="outline" onClick={disconnect}
                      className="mt-7 border-rose-500/40 text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 bg-transparent">
                      <Unplug className="h-4 w-4 mr-2" /> Desconectar número
                    </Button>
                  )}
                </motion.div>
              ) : (
                <motion.div key="qr" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center text-center py-2">
                  <div className="p-3 rounded-2xl bg-white shadow-xl">
                    {state.qr_image ? (
                      <QrImage src={state.qr_image} />
                    ) : (
                      <div className="w-56 h-56 sm:w-64 sm:h-64 grid place-items-center bg-slate-100 rounded-lg">
                        {state.status === "connecting"
                          ? <Loader2 className="h-12 w-12 text-slate-400 animate-spin" />
                          : <QrCode className="h-16 w-16 text-slate-300" />}
                      </div>
                    )}
                  </div>
                  <p data-testid="wa-status-text" className="mt-5 text-sm text-slate-300">
                    {{
                      waiting_qr: "Aguardando leitura do QR Code… (ele se renova sozinho)",
                      connecting: "Conectando ao WhatsApp…",
                    }[state.status] || (isAdmin ? "Clique em “Gerar QR Code” para iniciar." : "")}
                  </p>
                  {!isAdmin && (
                    <p data-testid="wa-admin-only-note" className="mt-3 text-sm text-amber-300">Só um administrador pode conectar ou trocar o WhatsApp da empresa.</p>
                  )}
                  <div className={`mt-5 flex flex-wrap items-center justify-center gap-3 ${isAdmin ? "" : "hidden"}`}>
                    <Button data-testid="generate-qr-btn" onClick={generateQr} disabled={loading}
                      className="bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold">
                      <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
                      {state.status === "disconnected" ? "Gerar QR Code" : "Gerar novo QR"}
                    </Button>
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
              A conexão funciona como o WhatsApp Web: o celular precisa ter internet de vez em quando.
              Por ser uma conexão não oficial, envios em massa podem levar o WhatsApp a bloquear o número.
              Uma cópia da conexão é salva na nuvem a cada minuto, então ela volta sozinha se o sistema reiniciar
              ou for publicado de novo. Só é preciso escanear outra vez se você desconectar aqui ou pelo celular.
            </div>
          </aside>
        </div>
        {isAdmin && <StatusPoster connected={state.status === "connected"} />}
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
