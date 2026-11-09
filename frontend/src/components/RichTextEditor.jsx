import { useEffect, useRef } from "react";
import { Bold, Italic, Underline, Heading2, List, ListOrdered, Quote, Link as LinkIcon, Eraser } from "lucide-react";

const TOOLS = [
  { cmd: "bold", Icon: Bold, label: "Negrito" },
  { cmd: "italic", Icon: Italic, label: "Itálico" },
  { cmd: "underline", Icon: Underline, label: "Sublinhado" },
  { cmd: "formatBlock", arg: "h2", Icon: Heading2, label: "Título" },
  { cmd: "insertUnorderedList", Icon: List, label: "Lista" },
  { cmd: "insertOrderedList", Icon: ListOrdered, label: "Lista numerada" },
  { cmd: "formatBlock", arg: "blockquote", Icon: Quote, label: "Destaque" },
  { cmd: "createLink", Icon: LinkIcon, label: "Link" },
  { cmd: "removeFormat", Icon: Eraser, label: "Limpar formatação" },
];

// Minimal rich-text editor (the server sanitises the HTML it receives).
export const RichTextEditor = ({ value, onChange }) => {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value || ""; }, [value]);
  const run = (t) => {
    ref.current?.focus();
    const arg = t.cmd === "createLink" ? window.prompt("Endereço do link (https://…)") : t.arg;
    if (t.cmd === "createLink" && !arg) return;
    document.execCommand(t.cmd, false, arg);
    onChange(ref.current.innerHTML);
  };
  return (
    <div className="rounded-md border border-white/[0.08] bg-[#111622]">
      <div className="flex flex-wrap gap-0.5 p-1 border-b border-white/[0.06]">
        {TOOLS.map((t) => (
          <button key={t.label} type="button" title={t.label} data-testid={`rte-${t.label.toLowerCase().replace(/\s+/g, "-")}`}
            onMouseDown={(e) => { e.preventDefault(); run(t); }}
            className="h-7 w-7 grid place-items-center rounded text-slate-400 hover:text-slate-100 hover:bg-white/[0.08]"><t.Icon className="h-3.5 w-3.5" /></button>
        ))}
      </div>
      <div ref={ref} data-testid="rte-area" contentEditable suppressContentEditableWarning onInput={(e) => onChange(e.currentTarget.innerHTML)}
        className="lesson-prose min-h-[160px] max-h-[40vh] overflow-y-auto p-3 text-sm text-slate-200 outline-none" />
    </div>
  );
};
