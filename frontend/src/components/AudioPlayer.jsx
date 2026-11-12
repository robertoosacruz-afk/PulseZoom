import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";

const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
const SPEEDS = [1, 1.5, 2];

// Voice note / audio player with a seek bar, 10 s back/forward and speed.
export const AudioPlayer = ({ src, id, seconds = 0 }) => {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(seconds || 0);
  const [speed, setSpeed] = useState(1);
  useEffect(() => { if (ref.current) ref.current.playbackRate = speed; }, [speed]);

  const toggle = () => (ref.current.paused ? ref.current.play().catch(() => setPlaying(false)) : ref.current.pause());
  const seek = (t) => { const a = ref.current; a.currentTime = Math.min(Math.max(0, t), dur || a.duration || 0); setTime(a.currentTime); };
  const onMeta = () => { const d = ref.current.duration; if (Number.isFinite(d) && d > 0) setDur(d); };
  const pct = dur ? (time / dur) * 100 : 0;
  const btn = "h-8 w-8 grid place-items-center rounded-full hover:bg-white/10 transition-colors shrink-0";

  return (
    <div data-testid={`audio-player-${id}`} className="flex items-center gap-1.5 w-64 max-w-full">
      <audio ref={ref} src={src} preload="metadata" data-testid={`attachment-audio-${id}`} onLoadedMetadata={onMeta} onDurationChange={onMeta}
        onTimeUpdate={(e) => setTime(e.target.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setTime(0); }} />
      <button data-testid={`audio-play-${id}`} type="button" onClick={toggle} aria-label={playing ? "Pausar" : "Tocar"}
        className="h-9 w-9 grid place-items-center rounded-full bg-white/15 hover:bg-white/25 transition-colors shrink-0">
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <input data-testid={`audio-seek-${id}`} type="range" min={0} max={dur || 0} step={0.1} value={time} aria-label="Posição do áudio"
          onChange={(e) => seek(Number(e.target.value))}
          style={{ background: `linear-gradient(to right, currentColor ${pct}%, rgba(255,255,255,0.2) ${pct}%)` }}
          className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-current [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white" />
        <div className="flex items-center justify-between text-[10px] font-mono opacity-75 mt-0.5">
          <span data-testid={`audio-time-${id}`}>{fmt(time)}</span>
          <span className="flex items-center">
            <button data-testid={`audio-back-${id}`} type="button" onClick={() => seek(time - 10)} className={btn} aria-label="Voltar 10 segundos"><RotateCcw className="h-3.5 w-3.5" /></button>
            <button data-testid={`audio-fwd-${id}`} type="button" onClick={() => seek(time + 10)} className={btn} aria-label="Avançar 10 segundos"><RotateCw className="h-3.5 w-3.5" /></button>
            <button data-testid={`audio-speed-${id}`} type="button" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}
              className="h-6 px-1.5 rounded-full bg-white/10 hover:bg-white/20 transition-colors">{speed}x</button>
          </span>
          <span data-testid={`attachment-audio-duration-${id}`}>{fmt(dur)}</span>
        </div>
      </div>
    </div>
  );
};
