import { useEffect, useRef, useState } from "react";

// Live input level (0..1) of a MediaStream, so the attendant sees the mic is really picking up sound.
export function useMicLevel(stream) {
  const [level, setLevel] = useState(0);
  const [silent, setSilent] = useState(false);
  const raf = useRef(null);

  useEffect(() => {
    if (!stream) { setLevel(0); setSilent(false); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let loudest = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
      loudest = Math.max(loudest, peak);
      setLevel(Math.min(1, peak * 4));
      setSilent(performance.now() - started > 2500 && loudest < 0.01);
      raf.current = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf.current); ctx.close().catch(() => {}); };
  }, [stream]);

  return { level, silent };
}
