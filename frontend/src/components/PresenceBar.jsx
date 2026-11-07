import { Eye, Keyboard, Mic } from "lucide-react";

const first = (n) => (n || "").split(" ")[0];
const list = (arr) => arr.map((p) => first(p.name)).join(", ");

export const PresenceBar = ({ others }) => {
  if (!others.length) return null;
  const typing = others.filter((p) => p.state === "typing");
  const recording = others.filter((p) => p.state === "recording");
  const viewing = others.filter((p) => p.state === "viewing");
  const active = typing.length || recording.length;
  return (
    <div data-testid="presence-bar"
      className={`px-4 py-1.5 border-b text-xs flex flex-wrap items-center gap-x-4 gap-y-1 ${active ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-sky-500/20 bg-sky-500/[0.06] text-sky-200"}`}>
      {typing.length > 0 && (
        <span data-testid="presence-typing" className="inline-flex items-center gap-1.5 font-medium">
          <Keyboard className="h-3.5 w-3.5 animate-pulse" /> {list(typing)} {typing.length > 1 ? "estão" : "está"} digitando uma resposta…
        </span>
      )}
      {recording.length > 0 && (
        <span data-testid="presence-recording" className="inline-flex items-center gap-1.5 font-medium">
          <Mic className="h-3.5 w-3.5 animate-pulse text-rose-300" /> {list(recording)} {recording.length > 1 ? "estão" : "está"} gravando áudio…
        </span>
      )}
      {viewing.length > 0 && (
        <span data-testid="presence-viewing" className="inline-flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5" /> {list(viewing)} também {viewing.length > 1 ? "estão" : "está"} com esta conversa aberta
        </span>
      )}
    </div>
  );
};
