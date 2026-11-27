import { useState } from "react";
import ReactCrop, { centerCrop, makeAspectCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Check, RotateCw, X } from "lucide-react";
import { cropPercent, rotateQuarter } from "@/components/editor/render";

const RATIOS = [{ label: "Livre", v: undefined }, { label: "1:1", v: 1 }, { label: "4:3", v: 4 / 3 }, { label: "16:9", v: 16 / 9 }];
const FULL = { unit: "%", x: 0, y: 0, width: 100, height: 100 };

// Crop (free or fixed ratio) and rotate step of the photo editor.
export const CropStep = ({ src: initial, onApply, onCancel }) => {
  const [src, setSrc] = useState(initial);
  const [aspect, setAspect] = useState(undefined);
  const [crop, setCrop] = useState(FULL);
  const [busy, setBusy] = useState(false);

  const fit = (a, img) => setCrop(a ? centerCrop(makeAspectCrop({ unit: "%", width: 90 }, a, img.width, img.height), img.width, img.height) : FULL);
  const pick = (v, e) => { setAspect(v); fit(v, e.currentTarget.closest("[data-crop-root]").querySelector("img")); };
  const rotate = async () => { setBusy(true); setSrc(await rotateQuarter(src, 1)); setBusy(false); };
  const apply = async () => {
    setBusy(true);
    const whole = crop.x <= 0.5 && crop.y <= 0.5 && crop.width >= 99.5 && crop.height >= 99.5;
    onApply(whole ? src : await cropPercent(src, crop));
  };

  return (
    <div data-crop-root className="absolute inset-0 flex flex-col">
      <div className="flex-1 min-h-0 grid place-items-center p-3 overflow-hidden">
        <ReactCrop crop={crop} onChange={(_, pc) => setCrop(pc)} aspect={aspect} keepSelection>
          <img src={src} alt="Recorte" onLoad={(e) => fit(aspect, e.currentTarget)} style={{ maxHeight: "calc(100vh - 220px)" }} className="max-w-full object-contain" />
        </ReactCrop>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap justify-center px-3 py-2">
        {RATIOS.map((r) => (
          <button key={r.label} data-testid={`crop-ratio-${r.label}`} type="button" onClick={(e) => pick(r.v, e)}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${aspect === r.v ? "bg-white text-black border-white" : "border-white/20 text-white/80"}`}>{r.label}</button>
        ))}
        <button data-testid="crop-rotate-btn" type="button" disabled={busy} onClick={rotate}
          className="px-3 py-1.5 rounded-full text-xs border border-white/20 text-white inline-flex items-center gap-1"><RotateCw className="h-3.5 w-3.5" /> Girar</button>
      </div>
      <div className="flex items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button data-testid="crop-cancel-btn" type="button" onClick={onCancel} className="h-12 w-12 grid place-items-center rounded-full bg-white/10 text-white"><X className="h-5 w-5" /></button>
        <button data-testid="crop-apply-btn" type="button" disabled={busy} onClick={apply} className="h-12 w-12 grid place-items-center rounded-full bg-emerald-500 text-emerald-950"><Check className="h-5 w-5" /></button>
      </div>
    </div>
  );
};
