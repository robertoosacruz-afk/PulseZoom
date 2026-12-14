import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CircleDashed, ImagePlus, X, Send, Images } from "lucide-react";
import { api } from "@/lib/api";

const COLORS = [["verde", "#128C7E"], ["azul", "#1E6FD9"], ["roxo", "#7E57C2"], ["vermelho", "#C62828"], ["laranja", "#EF6C00"], ["preto", "#111111"]];
const LABEL = { queued: "Enviando…", sending: "Enviando…", sent: "Publicado", failed: "Falhou", scheduled: "Agendado", cancelled: "Cancelado" };
const WEEK = [[6, "D"], [0, "S"], [1, "T"], [2, "Q"], [3, "Q"], [4, "S"], [5, "S"]]; // Python weekday: Mon=0
const DAY_NAMES = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const fmtWhen = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// Post a WhatsApp Status (text on a color, or photo/video with caption) from the company's number. Whole team (admins and attendants).
export function StatusPoster({ connected }) {
  const [text, setText] = useState("");
  const [color, setColor] = useState("verde");
  const [file, setFile] = useState(null);
  const [gal, setGal] = useState(null); // picked from the Gestão gallery
  const [gallery, setGallery] = useState(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState("");
  const [repeat, setRepeat] = useState(false);
  const [days, setDays] = useState([0, 1, 2, 3, 4, 5, 6]);
  const [rtime, setRtime] = useState("09:00");
  const [repeats, setRepeats] = useState([]);
  const [posts, setPosts] = useState([]);
  const input = useRef(null);
  const load = () => {
    api.get("/whatsapp/status").then((r) => setPosts(r.data)).catch(() => {});
    api.get("/whatsapp/status/repeats").then((r) => setRepeats(r.data)).catch(() => {});
  };
  const toggleDay = (d) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]);
  const stop = (id) => api.post(`/whatsapp/status/repeats/${id}/stop`).then(() => { toast("Repetição parada"); load(); }).catch((e) => toast.error(e.response?.data?.detail || "Não foi possível parar"));
  useEffect(() => { load(); const i = setInterval(load, 8000); return () => clearInterval(i); }, []);
  const preview = file ? URL.createObjectURL(file) : gal ? `${process.env.REACT_APP_BACKEND_URL}/api/media/${gal.file_id}` : null;
  const media = file ? { type: file.type } : gal ? { type: gal.content_type } : null;
  const openGallery = () => (gallery ? setGallery(null) : api.get("/gestao/media").then((r) => setGallery(r.data.filter((m) => ["image", "video"].includes(m.kind)))).catch(() => toast.error("Não foi possível abrir a galeria")));
  const pickFile = (f) => { setFile(f); setGal(null); };
  const clearMedia = () => { setFile(null); setGal(null); };
  const post = async () => {
    const fd = new FormData();
    fd.append("text", text); fd.append("color", color);
    if (file) fd.append("file", file);
    if (gal) fd.append("gallery_id", gal.id);
    if (repeat) { fd.append("repeat_days", days.join(",")); fd.append("repeat_time", rtime); }
    else if (at) fd.append("at", new Date(at).toISOString());
    setBusy(true);
    try { await api.post("/whatsapp/status", fd); toast.success(repeat ? "Status repetido programado" : at ? `Status agendado para ${fmtWhen(new Date(at).toISOString())}` : "Status enviado para o WhatsApp"); setText(""); clearMedia(); setAt(""); load(); }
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
            placeholder={media ? "Legenda (opcional)" : "Escreva o texto do status…"} className="w-full rounded-lg bg-[#1A2130] border border-white/[0.08] p-3 text-sm outline-none focus:border-emerald-500/40" />
          {!media && <div className="flex gap-1.5">{COLORS.map(([c, hex]) => (
            <button key={c} type="button" data-testid={`status-color-${c}`} onClick={() => setColor(c)} title={c} style={{ background: hex }}
              className={`h-7 w-7 rounded-full border-2 ${color === c ? "border-white" : "border-transparent"}`} />
          ))}</div>}
          <div className="flex gap-2">
            <input ref={input} type="file" accept="image/*,video/*" className="hidden" data-testid="status-file" onChange={(e) => pickFile(e.target.files?.[0] || null)} />
            <button type="button" data-testid="status-pick-file" onClick={() => input.current?.click()} className="h-9 px-3 rounded-lg border border-white/[0.1] text-xs text-slate-300 flex items-center gap-1.5 hover:bg-white/[0.04]"><ImagePlus className="h-4 w-4" /> Foto ou vídeo</button>
            <button type="button" data-testid="status-open-gallery" onClick={openGallery} className="h-9 px-3 rounded-lg border border-white/[0.1] text-xs text-slate-300 flex items-center gap-1.5 hover:bg-white/[0.04]"><Images className="h-4 w-4" /> Da galeria</button>
            <button type="button" data-testid="status-post" disabled={busy || (!connected && !at && !repeat) || (!text.trim() && !media) || (repeat && !days.length)} onClick={post}
              className="h-9 px-4 rounded-lg bg-emerald-500 text-emerald-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"><Send className="h-3.5 w-3.5" /> {repeat ? "Programar repetição" : at ? "Agendar status" : "Postar status"}</button>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            <input type="checkbox" data-testid="status-repeat-toggle" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} className="accent-emerald-500" /> Repetir toda semana
          </label>
          {repeat && (
            <div data-testid="status-repeat-box" className="flex flex-wrap items-center gap-1.5">
              {WEEK.map(([d, l], i) => (
                <button key={i} type="button" data-testid={`status-repeat-day-${d}`} onClick={() => toggleDay(d)}
                  className={`h-7 w-7 rounded-full text-[11px] font-semibold border ${days.includes(d) ? "bg-emerald-500 text-emerald-950 border-emerald-500" : "border-white/[0.12] text-slate-400"}`}>{l}</button>
              ))}
              <input data-testid="status-repeat-time" type="time" value={rtime} onChange={(e) => setRtime(e.target.value)}
                className="h-8 rounded-md bg-[#1A2130] border border-white/[0.08] px-2 text-xs text-slate-200 [color-scheme:dark]" />
            </div>
          )}
          {!repeat && <label className="flex items-center gap-2 text-[11px] text-slate-400">Agendar para
            <input data-testid="status-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)}
              className="h-8 rounded-md bg-[#1A2130] border border-white/[0.08] px-2 text-xs text-slate-200 [color-scheme:dark]" />
            {at && <button type="button" data-testid="status-at-clear" onClick={() => setAt("")} className="text-slate-500 hover:text-slate-300">postar agora</button>}
          </label>}
          {!connected && <p className="text-[11px] text-amber-300">{at ? "O WhatsApp precisa estar conectado no horário agendado." : "Conecte o WhatsApp acima para postar (ou agende)."}</p>}
        </div>
        <div data-testid="status-preview" className="aspect-[9/16] max-h-64 rounded-xl overflow-hidden grid place-items-center relative text-center p-3"
          style={{ background: media ? "#000" : COLORS.find(([c]) => c === color)[1] }}>
          {media ? (media.type.startsWith("video") ? <video src={preview} className="max-h-full" muted /> : <img src={preview} alt="" className="max-h-full object-contain" />)
            : <p className="text-white text-sm font-semibold whitespace-pre-wrap break-words">{text || "Prévia do status"}</p>}
          {media && <button type="button" data-testid="status-remove-file" onClick={clearMedia} className="absolute top-1.5 right-1.5 h-6 w-6 grid place-items-center rounded-full bg-black/60"><X className="h-3.5 w-3.5" /></button>}
        </div>
      </div>
      {gallery && (
        <div data-testid="status-gallery" className="mt-3 rounded-lg border border-white/[0.08] p-2">
          {gallery.length === 0 ? <p className="text-xs text-slate-500 p-2">A galeria de mídias da Gestão ainda não tem fotos ou vídeos.</p> : (
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 max-h-48 overflow-y-auto">
              {gallery.map((m) => (
                <button key={m.id} type="button" data-testid={`status-gallery-${m.id}`} onClick={() => { setGal(m); setFile(null); setGallery(null); }} title={m.label || m.filename}
                  className="relative aspect-square rounded-md overflow-hidden border border-white/[0.08] hover:border-emerald-400/60 bg-black">
                  {m.kind === "video" ? <video src={`${process.env.REACT_APP_BACKEND_URL}/api/media/${m.file_id}`} className="h-full w-full object-cover" muted />
                    : <img src={`${process.env.REACT_APP_BACKEND_URL}/api/media/${m.file_id}`} alt="" className="h-full w-full object-cover" />}
                  {m.label && <span className="absolute bottom-0 inset-x-0 bg-black/70 text-[9px] text-white truncate px-1">{m.label}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {repeats.length > 0 && (
        <ul data-testid="status-repeats" className="mt-4 space-y-1.5">
          {repeats.map((r) => (
            <li key={r.id} data-testid={`status-repeat-${r.id}`} className="text-xs text-slate-300 flex gap-2 items-center rounded-md bg-emerald-500/[0.05] border border-emerald-500/15 px-2 py-1.5">
              <span className="text-emerald-300 shrink-0">Repete</span>
              <span className="truncate flex-1">{r.kind === "text" ? r.text : `${r.kind === "video" ? "Vídeo" : "Foto"}${r.text ? ` · ${r.text}` : ""}`}</span>
              <span className="text-slate-500 shrink-0">{r.days.length === 7 ? "todo dia" : r.days.map((d) => DAY_NAMES[d]).join(", ")} às {r.time}{r.next_at ? ` · próximo ${fmtWhen(r.next_at)}` : ""}</span>
              <button type="button" data-testid={`status-repeat-stop-${r.id}`} onClick={() => stop(r.id)} className="text-rose-300 hover:text-rose-200 shrink-0">parar</button>
            </li>
          ))}
        </ul>
      )}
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
