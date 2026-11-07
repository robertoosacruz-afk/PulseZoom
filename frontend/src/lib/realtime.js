import { useEffect, useRef } from "react";
import { API } from "@/lib/api";

const listeners = new Set();
let running = false;

async function connectLoop() {
  let delay = 1000;
  let lastTs = null;
  let failed = false;
  while (listeners.size > 0) {
    try {
      const token = await window.Clerk?.session?.getToken();
      const qs = lastTs ? `?since=${lastTs}` : "";
      const res = await fetch(`${API}/events${qs}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
      if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
      delay = 1000;
      if (failed) { failed = false; listeners.forEach((fn) => fn({ kind: "reconnected" })); }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done || listeners.size === 0) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop();
        for (const p of parts) {
          const line = p.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          try {
            const ev = JSON.parse(line.slice(6));
            if (ev.ts) lastTs = Math.max(lastTs || 0, ev.ts);
            if (ev.kind !== "hello") listeners.forEach((fn) => fn(ev));
          } catch {}
        }
      }
    } catch {
      failed = true;
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 15000);
    }
  }
  running = false;
}

// Calls `handler(event)` for every live update: {conv_id, kind: "message"|"update"|"delivery"|"reconnected", author}
export function useLiveEvents(handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const fn = (ev) => ref.current(ev);
    listeners.add(fn);
    if (!running) { running = true; connectLoop(); }
    return () => { listeners.delete(fn); };
  }, []);
}

let audioCtx;
export function playNewMessageSound() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.15, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.12);
      o.stop(t + i * 0.12 + 0.2);
    });
  } catch {}
}
