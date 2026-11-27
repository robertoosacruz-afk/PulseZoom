import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { EMOJI_FONT } from "@/components/editor/render";

export const COLORS = ["#ffffff", "#000000", "#ef4444", "#f59e0b", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"];
const EMOJIS = "😀 😂 🥰 😍 😎 🤩 😉 😊 🙏 👍 👏 🙌 💪 👌 ✌️ 🤝 ❤️ 🔥 ⭐ ✨ 🎉 🎁 💰 💸 📺 📱 📶 📡 🎬 🍿 ⚽ 🏆 ✅ ❌ ⚠️ 🚀 💯 👉 👆 📌 ⏰ 📅 🆕 🆓 🔴 🟢 😢 😡".split(" ");

export const Swatches = ({ value, onChange, testPrefix }) => (
  <div className="flex items-center gap-1.5 flex-wrap justify-center">
    {COLORS.map((c) => (
      <button key={c} type="button" data-testid={`${testPrefix}-color-${c.slice(1)}`} onClick={() => onChange(c)} aria-label={c}
        style={{ background: c }} className={`h-7 w-7 rounded-full border-2 transition-transform ${value === c ? "border-white scale-110" : "border-white/30"}`} />
    ))}
  </div>
);

export const EmojiPicker = ({ onPick, onClose }) => (
  <div data-testid="editor-emoji-picker" onClick={onClose} className="absolute inset-0 z-40 bg-black/60 flex items-end sm:items-center justify-center">
    <div onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-md bg-[#111622] border border-white/[0.08] rounded-t-2xl sm:rounded-2xl p-4 grid grid-cols-8 gap-1.5">
      {EMOJIS.map((em) => (
        <button key={em} type="button" data-testid={`editor-emoji-item-${em}`} onClick={() => onPick(em)} style={{ fontFamily: EMOJI_FONT }}
          className="text-2xl h-10 rounded-lg hover:bg-white/10 transition-colors">{em}</button>
      ))}
    </div>
  </div>
);

// Full-screen text entry (new text or editing an existing one).
export const TextEntry = ({ initial, onDone, onCancel }) => {
  const [text, setText] = useState(initial?.text || "");
  const [color, setColor] = useState(initial?.color || "#ffffff");
  useEffect(() => { setText(initial?.text || ""); setColor(initial?.color || "#ffffff"); }, [initial]);
  return (
    <div data-testid="editor-text-entry" className="absolute inset-0 z-40 bg-black/80 flex flex-col items-center justify-center gap-4 p-6">
      <textarea data-testid="editor-text-input" autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={200}
        placeholder="Digite o texto" style={{ color, textShadow: "0 0 3px rgba(0,0,0,.9)" }}
        className="w-full max-w-lg bg-transparent text-center text-3xl font-bold outline-none resize-none placeholder:text-white/40" />
      <Swatches value={color} onChange={setColor} testPrefix="text" />
      <div className="flex gap-3">
        <button type="button" data-testid="editor-text-cancel" onClick={onCancel} className="px-4 h-10 rounded-full bg-white/10 text-white text-sm">Cancelar</button>
        <button type="button" data-testid="editor-text-done" onClick={() => onDone(text.trim(), color)}
          className="px-4 h-10 rounded-full bg-emerald-500 text-emerald-950 text-sm font-semibold inline-flex items-center gap-1"><Check className="h-4 w-4" /> Pronto</button>
      </div>
    </div>
  );
};
