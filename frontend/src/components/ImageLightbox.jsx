import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { MediaOverlay } from "@/components/MediaOverlay";

const Arrow = ({ side, onClick, testId }) => (
  <button type="button" data-testid={testId} aria-label={side === "left" ? "Foto anterior" : "Próxima foto"} onClick={(e) => { e.stopPropagation(); onClick(); }}
    className={`absolute top-1/2 -translate-y-1/2 ${side === "left" ? "left-2 sm:left-4" : "right-2 sm:right-4"} z-10 h-12 w-12 grid place-items-center rounded-full bg-white/10 hover:bg-white/25 text-white backdrop-blur-md transition-colors`}>
    {side === "left" ? <ChevronLeft className="h-7 w-7" /> : <ChevronRight className="h-7 w-7" />}
  </button>
);

// Full-screen photo viewer; the phone's back button closes it. With `items`, arrows/keys/swipe move between the chat's photos.
export const ImageLightbox = ({ src, fileId, filename, onClose, items, index = 0 }) => {
  const list = items?.length ? items : [{ src, fileId, filename }];
  const [i, setI] = useState(Math.min(index, list.length - 1));
  const touch = useRef(null);
  const go = (d) => setI((x) => Math.min(list.length - 1, Math.max(0, x + d)));
  useEffect(() => {
    const onKey = (e) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = list[i];
  const multi = list.length > 1;
  return (
    <MediaOverlay testId="image-lightbox" fileId={cur.fileId} filename={cur.filename} subtitle={multi ? `${i + 1} de ${list.length}` : undefined} onClose={onClose}>
      <div className="absolute inset-0 flex items-center justify-center p-2 overflow-hidden"
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (touch.current ?? 0); if (Math.abs(dx) > 50) go(dx > 0 ? -1 : 1); touch.current = null; }}>
        <img key={cur.src} src={cur.src} alt={cur.filename} onClick={(e) => e.stopPropagation()} data-testid="image-lightbox-img"
          style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto" }} className="block object-contain select-none animate-in fade-in duration-150" />
        {multi && i > 0 && <Arrow side="left" testId="image-lightbox-prev" onClick={() => go(-1)} />}
        {multi && i < list.length - 1 && <Arrow side="right" testId="image-lightbox-next" onClick={() => go(1)} />}
      </div>
    </MediaOverlay>
  );
};
