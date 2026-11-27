import { useEffect, useRef } from "react";
import { drawStrokes } from "@/components/editor/render";

// Freehand layer over the photo; active only in draw mode.
export const DrawLayer = ({ size, strokes, active, color, width, onStroke }) => {
  const ref = useRef(null);
  const current = useRef(null);

  const paint = () => {
    const c = ref.current;
    if (!c || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    drawStrokes(ctx, current.current ? [...strokes, current.current] : strokes, size.w, size.h);
  };
  useEffect(paint);

  const at = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const down = (e) => {
    if (!active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    current.current = { color, width, points: [at(e)] };
    paint();
  };
  const move = (e) => { if (current.current) { current.current.points.push(at(e)); paint(); } };
  const up = () => { if (current.current) { onStroke(current.current); current.current = null; } };

  return (
    <canvas ref={ref} data-testid="editor-draw-layer" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ width: size.w, height: size.h, touchAction: active ? "none" : "auto" }}
      className={`absolute inset-0 ${active ? "cursor-crosshair z-20" : "pointer-events-none z-0"}`} />
  );
};
