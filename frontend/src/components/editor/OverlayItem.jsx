import { useRef } from "react";
import { EMOJI_FONT } from "@/components/editor/render";
import { shapeUrl } from "@/components/editor/Shapes";

// Draggable emoji / text placed over the photo (position = centre, in fractions of the photo).
export const OverlayItem = ({ it, size, selected, onSelect, onMove, onEdit }) => {
  const drag = useRef(null);
  const down = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: it.x, oy: it.y, moved: false };
    onSelect(it.id);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / size.w, dy = (e.clientY - d.y) / size.h;
    if (Math.abs(dx) + Math.abs(dy) > 0.005) d.moved = true;
    onMove(it.id, Math.min(1, Math.max(0, d.ox + dx)), Math.min(1, Math.max(0, d.oy + dy)));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && selected && it.kind === "text") onEdit(it);
  };
  const px = it.size * size.w;
  if (it.kind === "shape") {
    return (
      <div data-testid={`editor-item-${it.id}`} onPointerDown={down} onPointerMove={move} onPointerUp={up}
        style={{ left: `${it.x * 100}%`, top: `${it.y * 100}%`, width: px, height: px, touchAction: "none" }}
        className={`absolute -translate-x-1/2 -translate-y-1/2 z-10 cursor-move rounded-md ${selected ? "outline outline-2 outline-dashed outline-white/80" : ""}`}>
        <img src={shapeUrl(it.shape, it.color)} alt="" draggable={false} className="h-full w-full pointer-events-none select-none" />
      </div>
    );
  }
  return (
    <div data-testid={`editor-item-${it.id}`} onPointerDown={down} onPointerMove={move} onPointerUp={up}
      style={{
        left: `${it.x * 100}%`, top: `${it.y * 100}%`, fontSize: px, lineHeight: 1.15, color: it.color, touchAction: "none",
        fontFamily: it.kind === "emoji" ? EMOJI_FONT : '"Manrope", sans-serif',
        textShadow: it.kind === "text" ? "0 0 3px rgba(0,0,0,.9), 0 1px 2px rgba(0,0,0,.9)" : undefined,
      }}
      className={`absolute -translate-x-1/2 -translate-y-1/2 z-10 select-none whitespace-pre text-center font-bold cursor-move rounded-md px-1 ${selected ? "outline outline-2 outline-dashed outline-white/80" : ""}`}>
      {it.text}
    </div>
  );
};
