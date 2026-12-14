import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CircleDashed, ImagePlus, X, Send } from "lucide-react";
import { api } from "@/lib/api";

const COLORS = [["verde", "#128C7E"], ["azul", "#1E6FD9"], ["roxo", "#7E57C2"], ["vermelho", "#C62828"], ["laranja", "#EF6C00"], ["preto", "#111111"]];
const LABEL = { queued: "Enviando…", sending: "Enviando…", sent: "Publicado", failed: "Falhou", scheduled: "Agendado", cancelled: "Cancelado" };
const fmtWhen = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// Post a WhatsApp Status (text on a color, or photo/video with caption) from the company's number. Whole team (admins and attendants).
export function StatusPoster({ connected }) {
  const [text, setText] = useState("");
  const [color, setColor] = useState("verde");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState("");
  const [posts, setPosts] = useState([]);
  const input = useRef(null);
  const load = () => api.get("/whatsapp/status").then((r) => setPosts(r.data)).catch(() => {});
  useEffect(() => { load(); const i = setInterval(load, 8000); return () => clearInterval(i); }, []);
  const preview = file ? URL.createObjectURL(file) : null;
  const post = async () => {
    const fd = new FormData();
    fd.append("text", text); fd.append("color", color);
    if (file) fd.append("file", file);
    if (at) fd.append("at", new Date(at).toISOString());
    setBusy(true);
    try { await api.post("/whatsapp/status", fd); toast.success(at ? `Status agendado para ${fmtWhen(new Date(at).toISOString())}` : "Status enviado para o WhatsApp"); setText(""); setFile(null); setAt(""); load(); }
    catch (e) { toast.error(e.response?.data?.detail || "Não foi possível postar o status"); }
    setBusy(false);
  };
  return (
    <section data-testid="status-poster" className="mt-6 bg-[#111622] border border-white/[0.06] rounded-2xl p-5 text-left">
      <p className="font-semibold flex items-center gap-2"><CircleDashed className="h-4 w-4 text-emerald-400" /> Postar status no WhatsApp</p>
      <p className="text-xs text-slate-400 mt-1">Aparece para os contatos do número conectado, conforme a privacidade de status do celular. Some em 24 h.</p>
      <div className="mt-4 grid sm:grid-cols-[1fr_180px] gap-4">
        <div className="space-y-2">
          <textarea data-testid="status-text" maxLength={700} rows={4} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={file ? "Legenda (opcional)" : "Escreva o texto do status…"} className="w-full rounded-lg bg-[#1A2130] border border-white/[0.08] p-3 text-sm outline-none focus:border-emerald-500/40" />
          {!file && <div className="flex gap-1.5">{COLORS.map(([c, hex]) => (
            <button key={c} type="button" data-testid={`status-color-${c}`} onClick={() => setColor(c)} title={c} style={{ background: hex }}
              className={`h-7 w-7 rounded-full border-2 ${color === c ? "border-white" : "border-transparent"}`} />
          ))}</div>}
          <div className="flex gap-2">
            <input ref={input} type="file" accept="image/*,video/*" className="hidden" data-testid="status-file" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            <button type="button" data-testid="status-pick-file" onClick={() => input.current?.click()} className="h-9 px-3 rounded-lg border border-white/[0.1] text-xs text-slate-300 flex items-center gap-1.5 hover:bg-white/[0.04]"><ImagePlus className="h-4 w-4" /> Foto ou vídeo</button>
            <button type="button" data-testid="status-post" disabled={busy || (!connected && !at) || (!text.trim() && !file)} onClick={post}
              className="h-9 px-4 rounded-lg bg-emerald-500 text-emerald-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"><Send className="h-3.5 w-3.5" /> {at ? "Agendar status" : "Postar status"}</button>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">Agendar para
            <input data-testid="status-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)}
              className="h-8 rounded-md bg-[#1A2130] border border-white/[0.08] px-2 text-xs text-slate-200 [color-scheme:dark]" />
            {at && <button type="button" data-testid="status-at-clear" onClick={() => setAt("")} className="text-slate-500 hover:text-slate-300">postar agora</button>}
          </label>
          {!connected && <p className="text-[11px] text-amber-300">{at ? "O WhatsApp precisa estar conectado no horário agendado." : "Conecte o WhatsApp acima para postar (ou agende)."}</p>}
        </div>
        <div data-testid="status-preview" className="aspect-[9/16] max-h-64 rounded-xl overflow-hidden grid place-items-center relative text-center p-3"
          style={{ background: file ? "#000" : COLORS.find(([c]) => c === color)[1] }}>
          {file ? (file.type.startsWith("video") ? <video src={preview} className="max-h-full" muted /> : <img src={preview} alt="" className="max-h-full object-contain" />)
            : <p className="text-white text-sm font-semibold whitespace-pre-wrap break-words">{text || "Prévia do status"}</p>}
          {file && <button type="button" data-testid="status-remove-file" onClick={() => setFile(null)} className="absolute top-1.5 right-1.5 h-6 w-6 grid place-items-center rounded-full bg-black/60"><X className="h-3.5 w-3.5" /></button>}
        </div>
      </div>
      {posts.length > 0 && (
        <ul data-testid="status-history" className="mt-4 space-y-1.5">
          {posts.slice(0, 10).map((p) => (
            <li key={p.id} data-testid={`status-post-${p.id}`} className="text-xs text-slate-400 flex gap-2">
              <span className={p.status === "sent" ? "text-emerald-300" : p.status === "failed" ? "text-rose-300" : p.status === "scheduled" ? "text-sky-300" : p.status === "cancelled" ? "text-slate-500" : "text-amber-300"}>{LABEL[p.status] || p.status}</span>
              <span className="truncate flex-1">{p.kind === "text" ? p.text : `${p.kind === "video" ? "Vídeo" : "Foto"}${p.text ? ` · ${p.text}` : ""}`}</span>
              <span className="text-slate-500">{p.created_by_name} · {p.scheduled_for ? `para ${fmtWhen(p.scheduled_for)}` : fmtWhen(p.created_at)}</span>
              {p.status === "scheduled" && <button type="button" data-testid={`status-cancel-${p.id}`} onClick={() => api.delete(`/whatsapp/status/${p.id}`).then(load).catch((e) => toast.error(e.response?.data?.detail || "Não foi possível cancelar"))}
                className="text-rose-300 hover:text-rose-200">cancelar</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
