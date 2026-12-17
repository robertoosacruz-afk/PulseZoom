import { useEffect, useRef } from "react";
import { API, getAuthToken } from "@/lib/api";

const listeners = new Set();
let running = false;

async function connectLoop() {
  let delay = 1000;
  let lastTs = null;
  let failed = false;
  while (listeners.size > 0) {
    try {
      const token = await getAuthToken();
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

// Louder 3-beep alarm for customers waiting too long (different from the new-message chime).
// Browsers keep audio locked until the user interacts with the page: unlock on the first click/tap/key.
if (typeof window !== "undefined") {
  const unlock = () => {
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {}
    ["pointerdown", "keydown", "touchstart"].forEach((e) => window.removeEventListener(e, unlock));
  };
  ["pointerdown", "keydown", "touchstart"].forEach((e) => window.addEventListener(e, unlock));
}

export function playWaitAlertSound() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t = audioCtx.currentTime;
    [660, 660, 990].forEach((freq, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "square";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + i * 0.22);
      g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.22 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.22 + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.22);
      o.stop(t + i * 0.22 + 0.2);
    });
  } catch {}
}

// Bright rising 4-note chime for a brand-new customer (different from the message chime and the wait alarm).
export function playNewClientSound() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t = audioCtx.currentTime;
    [523, 659, 784, 1047].forEach((freq, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "triangle";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + i * 0.13);
      g.gain.exponentialRampToValueAtTime(0.2, t + i * 0.13 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.13 + 0.3);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.13);
      o.stop(t + i * 0.13 + 0.32);
    });
  } catch {}
}
