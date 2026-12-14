import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { MediaOverlay, OverlayButton } from "@/components/MediaOverlay";

const MAX = 5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

const Arrow = ({ side, onClick, testId }) => (
  <button type="button" data-testid={testId} aria-label={side === "left" ? "Foto anterior" : "Próxima foto"} onClick={(e) => { e.stopPropagation(); onClick(); }}
    className={`absolute top-1/2 -translate-y-1/2 ${side === "left" ? "left-2 sm:left-4" : "right-2 sm:right-4"} z-10 h-12 w-12 grid place-items-center rounded-full bg-white/10 hover:bg-white/25 text-white backdrop-blur-md transition-colors`}>
    {side === "left" ? <ChevronLeft className="h-7 w-7" /> : <ChevronRight className="h-7 w-7" />}
  </button>
);

// zoom state: pinch with two fingers, double tap/click, mouse wheel; drag to move while zoomed
function useZoom(resetKey) {
  const [z, setZ] = useState({ s: 1, x: 0, y: 0 });
  const g = useRef({});
  useEffect(() => setZ({ s: 1, x: 0, y: 0 }), [resetKey]);
  const zoomAt = (s, cx = 0, cy = 0) => setZ((p) => {
    const ns = clamp(s, 1, MAX);
    if (ns === 1) return { s: 1, x: 0, y: 0 };
    const k = ns / p.s;
    return { s: ns, x: cx - (cx - p.x) * k, y: cy - (cy - p.y) * k };
  });
  const center = (el, x, y) => { const r = el.getBoundingClientRect(); return [x - r.left - r.width / 2, y - r.top - r.height / 2]; };
  return {
    z, zoomAt,
    toggle: (e) => { const [cx, cy] = center(e.currentTarget, e.clientX, e.clientY); z.s > 1 ? zoomAt(1) : zoomAt(2.5, cx, cy); },
    wheel: (e) => { const [cx, cy] = center(e.currentTarget, e.clientX, e.clientY); zoomAt(z.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), cx, cy); },
    start: (t) => { g.current = t.length === 2 ? { d: dist(t), s: z.s } : { px: t[0].clientX, py: t[0].clientY, x: z.x, y: z.y }; },
    move: (t) => {
      if (t.length === 2 && g.current.d) zoomAt(g.current.s * (dist(t) / g.current.d));
      else if (t.length === 1 && z.s > 1 && g.current.px != null) setZ((p) => ({ ...p, x: g.current.x + t[0].clientX - g.current.px, y: g.current.y + t[0].clientY - g.current.py }));
    },
  };
}

// Full-screen photo viewer; the phone's back button closes it. With `items`, arrows/keys/swipe move between photos.
export const ImageLightbox = ({ src, fileId, filename, onClose, items, index = 0 }) => {
  const list = items?.length ? items : [{ src, fileId, filename }];
  const [i, setI] = useState(Math.min(index, list.length - 1));
  const cur = list[i];
  const zoom = useZoom(cur.src);
  const swipe = useRef(null);
  const lastTap = useRef(0);
  const drag = useRef(null);
  const go = (d) => setI((x) => Math.min(list.length - 1, Math.max(0, x + d)));
  useEffect(() => {
    const onKey = (e) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const multi = list.length > 1;
  const zoomed = zoom.z.s > 1;
  const onTouchStart = (e) => { zoom.start(e.touches); swipe.current = e.touches.length === 1 && !zoomed ? e.touches[0].clientX : null; };
  const onTouchEnd = (e) => {
    const t = e.changedTouches[0];
    if (swipe.current != null && e.touches.length === 0) { const dx = t.clientX - swipe.current; if (Math.abs(dx) > 50) go(dx > 0 ? -1 : 1); }
    swipe.current = null;
    if (e.touches.length === 0 && e.changedTouches.length === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) { e.preventDefault(); zoom.toggle({ currentTarget: e.currentTarget, clientX: t.clientX, clientY: t.clientY }); lastTap.current = 0; } else lastTap.current = now;
    }
    if (e.touches.length) zoom.start(e.touches);
  };
  const extra = (
    <>
      <OverlayButton testId="image-lightbox-zoom-out" label="Diminuir" onClick={(e) => { e.stopPropagation(); zoom.zoomAt(zoom.z.s / 1.5); }}><ZoomOut className="h-5 w-5" /></OverlayButton>
      <OverlayButton testId="image-lightbox-zoom-in" label="Ampliar" onClick={(e) => { e.stopPropagation(); zoom.zoomAt(zoom.z.s * 1.5); }}><ZoomIn className="h-5 w-5" /></OverlayButton>
    </>
  );
  return (
    <MediaOverlay testId="image-lightbox" fileId={cur.fileId} filename={cur.filename} subtitle={multi ? `${i + 1} de ${list.length}` : undefined} onClose={onClose} extra={extra} onBackdrop={!zoomed}>
      <div data-testid="image-lightbox-stage" className="absolute inset-0 flex items-center justify-center p-2 overflow-hidden touch-none"
        onDoubleClick={(e) => { e.stopPropagation(); zoom.toggle(e); }} onWheel={zoom.wheel}
        onTouchStart={onTouchStart} onTouchMove={(e) => zoom.move(e.touches)} onTouchEnd={onTouchEnd}
        onMouseDown={(e) => { if (zoomed) { e.preventDefault(); drag.current = true; zoom.start([e]); } }}
        onMouseMove={(e) => drag.current && zoom.move([e])}
        onMouseUp={() => { drag.current = null; }} onMouseLeave={() => { drag.current = null; }}>
        <img key={cur.src} src={cur.src} alt={cur.filename} onClick={(e) => e.stopPropagation()} draggable={false} data-testid="image-lightbox-img"
          style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto", transform: `translate(${zoom.z.x}px, ${zoom.z.y}px) scale(${zoom.z.s})`, transition: drag.current ? "none" : "transform 120ms ease-out" }}
          className={`block object-contain select-none ${zoomed ? "cursor-grab" : "cursor-zoom-in"}`} />
        {multi && i > 0 && !zoomed && <Arrow side="left" testId="image-lightbox-prev" onClick={() => go(-1)} />}
        {multi && i < list.length - 1 && !zoomed && <Arrow side="right" testId="image-lightbox-next" onClick={() => go(1)} />}
      </div>
    </MediaOverlay>
  );
};
