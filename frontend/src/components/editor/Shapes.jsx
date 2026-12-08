// WhatsApp-style "Formas": outline/bubble shapes placed over the photo (SVG, colour follows the chosen swatch).
const GREEN = "#4ade80";
const CREAM = "#fefce8";

export const SHAPES = {
  arrow: { label: "Seta", svg: (c) => `<path d="M14 86 L82 18 M46 16 H84 V54" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>` },
  circle: { label: "Círculo", svg: (c) => `<circle cx="50" cy="50" r="40" fill="none" stroke="${c}" stroke-width="8"/>` },
  square: { label: "Quadrado", svg: (c) => `<rect x="10" y="10" width="80" height="80" fill="none" stroke="${c}" stroke-width="8"/>` },
  thought: { label: "Pensamento", svg: (c) => `<path d="M26 64c-12 0-18-10-14-19-8-7-2-20 9-19 3-11 17-14 25-6 7-8 21-6 24 4 11-1 17 11 11 19 7 8 0 20-11 18-4 9-18 11-25 4-6 5-15 4-19-1z" fill="${CREAM}" stroke="${c}" stroke-width="5" stroke-linejoin="round"/><circle cx="20" cy="80" r="6" fill="${CREAM}" stroke="${c}" stroke-width="4"/><circle cx="10" cy="92" r="3.5" fill="${CREAM}" stroke="${c}" stroke-width="3"/>` },
  oval: { label: "Balão", svg: (c) => `<path d="M50 14c24 0 42 13 42 30s-18 30-42 30c-6 0-11-1-16-2L10 86l12-18C13 62 8 54 8 44 8 27 26 14 50 14z" fill="${CREAM}" stroke="${c}" stroke-width="5" stroke-linejoin="round"/>` },
  box: { label: "Caixa de fala", svg: (c) => `<path d="M14 14h72a6 6 0 0 1 6 6v44a6 6 0 0 1-6 6H36L18 88l4-18h-8a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z" fill="${CREAM}" stroke="${c}" stroke-width="5" stroke-linejoin="round"/>` },
};

export const shapeUrl = (shape, color = GREEN) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${SHAPES[shape].svg(color)}</svg>`)}`;

export function ShapePicker({ onPick, onClose }) {
  return (
    <div data-testid="editor-shape-picker" onClick={onClose} className="absolute inset-0 z-30 flex items-end bg-black/40">
      <div onClick={(e) => e.stopPropagation()} className="w-full bg-[#0E121B] border-t border-white/[0.08] rounded-t-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="text-sm font-semibold text-slate-200 mb-3">Formas</p>
        <div className="grid grid-cols-6 gap-3">
          {Object.entries(SHAPES).map(([k, v]) => (
            <button key={k} type="button" data-testid={`editor-shape-${k}`} title={v.label} onClick={() => onPick(k)}
              className="aspect-square rounded-xl bg-white/[0.04] hover:bg-white/[0.1] p-2 transition-colors">
              <img src={shapeUrl(k)} alt={v.label} className="h-full w-full" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export const SHAPE_GREEN = GREEN;
