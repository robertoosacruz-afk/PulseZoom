import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Mic, Square, Trash2, Send, Loader2, MicOff } from "lucide-react";
import { toast } from "sonner";
import { useMicLevel } from "@/lib/useMicLevel";

const MAX_SECONDS = 600;
const MIC_KEY = "pz-mic-device";
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const MIME = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/mp4"];
const pickMime = () => (window.MediaRecorder ? MIME.find((t) => MediaRecorder.isTypeSupported?.(t)) || "" : null);

const MicSelect = ({ devices, value, onChange }) => devices.length < 2 ? null : (
  <select data-testid="voice-mic-select" value={value} onChange={(e) => onChange(e.target.value)} title="Microfone"
    className="max-w-[120px] sm:max-w-[180px] bg-[#0A0D14] border border-white/[0.08] rounded text-[11px] text-slate-300 px-1 h-7">
    {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microfone ${i + 1}`}</option>)}
  </select>
);

// Records with the browser's own MediaRecorder; the server converts it to a WhatsApp voice note.
export function VoiceRecorder({ disabled, onActiveChange, onSend }) {
  const [state, setState] = useState("idle"); // idle | recording | preview | sending
  const [seconds, setSeconds] = useState(0);
  const [clip, setClip] = useState(null);
  const [live, setLive] = useState(null);
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem(MIC_KEY) || "");
  const { level, silent } = useMicLevel(state === "recording" ? live : null);
  const rec = useRef(null);
  const stream = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  const started = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { onActiveChange?.(state !== "idle"); }, [state]);

  const releaseMic = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setLive(null); };
  useEffect(() => () => { // unmount (e.g. switching conversation): drop any recording, free the mic
    clearInterval(timer.current);
    if (rec.current) { rec.current.onstop = null; try { rec.current.stop(); } catch {} }
    releaseMic();
    onActiveChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async (micId = deviceId) => {
    const mimeType = pickMime();
    if (mimeType === null || !navigator.mediaDevices?.getUserMedia) return toast.error("Este navegador não permite gravar áudio");
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: { ideal: 1 } };
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: micId ? { ...audio, deviceId: { exact: micId } } : audio });
    } catch (e) {
      if (micId && e?.name === "OverconstrainedError") { localStorage.removeItem(MIC_KEY); setDeviceId(""); return start(""); }
      return toast.error("Permita o uso do microfone para gravar áudio");
    }
    navigator.mediaDevices.enumerateDevices().then((all) => setDevices(all.filter((d) => d.kind === "audioinput" && d.deviceId))).catch(() => {});
    setDeviceId(stream.current.getAudioTracks()[0]?.getSettings?.().deviceId || micId);
    setLive(stream.current);
    const r = new MediaRecorder(stream.current, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
    chunks.current = [];
    r.ondataavailable = (e) => { if (e.data?.size) chunks.current.push(e.data); };
    r.onstop = () => {
      releaseMic();
      const blob = new Blob(chunks.current, { type: r.mimeType || mimeType || "audio/webm" });
      const secs = Math.max(1, Math.round((Date.now() - started.current) / 1000));
      setClip({ blob, url: URL.createObjectURL(blob), seconds: secs });
      setState("preview");
    };
    rec.current = r;
    r.start(250);
    started.current = Date.now();
    setSeconds(0);
    setState("recording");
    clearInterval(timer.current);
    timer.current = setInterval(() => {
      const s = Math.round((Date.now() - started.current) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS) stop();
    }, 250);
  };
  const stop = () => { clearInterval(timer.current); if (rec.current?.state === "recording") rec.current.stop(); };
  const discard = () => {
    clearInterval(timer.current);
    if (rec.current?.state === "recording") { rec.current.onstop = null; rec.current.stop(); }
    releaseMic();
    if (clip) URL.revokeObjectURL(clip.url);
    setClip(null); setState("idle");
  };
  const switchMic = (id) => {
    localStorage.setItem(MIC_KEY, id);
    if (rec.current?.state === "recording") { rec.current.onstop = null; rec.current.stop(); }
    releaseMic();
    start(id);
  };
  const send = async () => {
    setState("sending");
    try { await onSend(clip.blob, clip.seconds); URL.revokeObjectURL(clip.url); setClip(null); setState("idle"); }
    catch { setState("preview"); }
  };

  if (state === "idle")
    return (
      <Button data-testid="voice-record-btn" type="button" variant="ghost" size="icon" disabled={disabled} onClick={() => start()} title="Gravar áudio"
        className="h-11 w-11 shrink-0 text-slate-300 hover:text-emerald-300 hover:bg-emerald-500/10">
        <Mic className="h-4 w-4" />
      </Button>
    );

  return (
    <div data-testid="voice-panel" className="flex-1 min-w-0 overflow-hidden flex items-center gap-2 h-11 rounded-md border border-white/[0.08] bg-[#111622] px-2">
      <Button data-testid="voice-discard-btn" type="button" variant="ghost" size="icon" onClick={discard} disabled={state === "sending"} title="Descartar"
        className="h-8 w-8 shrink-0 text-slate-400 hover:text-rose-400"><Trash2 className="h-4 w-4" /></Button>
      {state === "recording" ? (
        <>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500 animate-pulse" />
          <span data-testid="voice-timer" className="text-sm font-mono text-slate-200 shrink-0">{fmt(seconds)}</span>
          {silent ? (
            <span data-testid="voice-silent-warning" className="flex-1 min-w-0 truncate text-[11px] text-amber-300 inline-flex items-center gap-1">
              <MicOff className="h-3.5 w-3.5 shrink-0" /> Microfone sem som — troque ao lado
            </span>
          ) : (
            <span className="flex-1 min-w-0 h-1.5 rounded-full bg-white/[0.06] overflow-hidden" title="Nível do microfone">
              <span data-testid="voice-level" className="block h-full bg-emerald-400 transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
          )}
          <MicSelect devices={devices} value={deviceId} onChange={switchMic} />
          <Button data-testid="voice-stop-btn" type="button" size="icon" onClick={stop} title="Parar e ouvir"
            className="h-8 w-8 shrink-0 bg-rose-500 hover:bg-rose-400 text-white"><Square className="h-3.5 w-3.5" /></Button>
        </>
      ) : (
        <>
          <audio data-testid="voice-preview" src={clip?.url} controls className="flex-1 min-w-0 w-0 h-8" />
          <span className="hidden sm:inline text-xs font-mono text-slate-400">{fmt(clip?.seconds || 0)}</span>
          <Button data-testid="voice-send-btn" type="button" size="icon" onClick={send} disabled={state === "sending"} title="Enviar áudio"
            className="h-8 w-8 shrink-0 bg-emerald-500 hover:bg-emerald-400 text-emerald-950">
            {state === "sending" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          </Button>
        </>
      )}
    </div>
  );
}
