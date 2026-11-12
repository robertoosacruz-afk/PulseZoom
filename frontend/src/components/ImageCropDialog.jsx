import { useEffect, useRef, useState } from "react";
import ReactCrop, { centerCrop, convertToPixelCrop, makeAspectCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { RotateCw, Send } from "lucide-react";

const RATIOS = [{ label: "Livre", v: undefined }, { label: "1:1", v: 1 }, { label: "4:3", v: 4 / 3 }, { label: "16:9", v: 16 / 9 }];
export const CROPPABLE = ["image/jpeg", "image/png", "image/webp"];

const rotated = (src, turns) => new Promise((resolve) => {
  if (!turns) return resolve(src);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    const side = turns % 2 === 1;
    c.width = side ? img.naturalHeight : img.naturalWidth;
    c.height = side ? img.naturalWidth : img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((turns * Math.PI) / 2);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    resolve(c.toDataURL("image/png"));
  };
  img.src = src;
});

const cropToFile = (img, crop, file) => new Promise((resolve) => {
  const sx = img.naturalWidth / img.width, sy = img.naturalHeight / img.height;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(crop.width * sx));
  c.height = Math.max(1, Math.round(crop.height * sy));
  c.getContext("2d").drawImage(img, crop.x * sx, crop.y * sy, c.width, c.height, 0, 0, c.width, c.height);
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  c.toBlob((b) => resolve(new File([b], file.name.replace(/\.\w+$/, "") + (type === "image/png" ? ".png" : ".jpg"), { type })), type, 0.92);
});

// Crop (free or fixed ratio) and rotate a photo before it is sent.
export const ImageCropDialog = ({ file, onCancel, onSend }) => {
  const [original, setOriginal] = useState(null);
  const [src, setSrc] = useState(null);
  const [turns, setTurns] = useState(0);
  const [aspect, setAspect] = useState(undefined);
  const [crop, setCrop] = useState();
  const [px, setPx] = useState(null);
  const imgRef = useRef(null);

  useEffect(() => {
    if (!file) return undefined;
    const url = URL.createObjectURL(file);
    setOriginal(url); setTurns(0); setAspect(undefined); setCrop(undefined); setPx(null);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => { if (original) rotated(original, turns).then(setSrc); }, [original, turns]);

  const fit = (a, img = imgRef.current) => {
    if (!img) return;
    const c = a ? centerCrop(makeAspectCrop({ unit: "%", width: 90 }, a, img.width, img.height), img.width, img.height)
      : { unit: "%", x: 0, y: 0, width: 100, height: 100 };
    setCrop(c);
    setPx(a ? convertToPixelCrop(c, img.width, img.height) : null);
  };
  const pickRatio = (v) => { setAspect(v); fit(v); };
  const send = async () => {
    const img = imgRef.current;
    const whole = !px || (px.width >= img.width - 1 && px.height >= img.height - 1);
    onSend(whole && !turns ? file : await cropToFile(img, whole ? { x: 0, y: 0, width: img.width, height: img.height } : px, file));
  };

  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent data-testid="image-crop-dialog" className="bg-[#0E121B] border-white/[0.08] text-slate-100 max-w-lg">
        <DialogHeader>
          <DialogTitle>Recortar foto</DialogTitle>
          <DialogDescription className="text-slate-400">Arraste os cantos para recortar, ou envie como está.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-1.5 flex-wrap">
          {RATIOS.map((r) => (
            <button key={r.label} data-testid={`crop-ratio-${r.label}`} type="button" onClick={() => pickRatio(r.v)}
              className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${aspect === r.v ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" : "border-white/[0.08] text-slate-400 hover:text-slate-200"}`}>{r.label}</button>
          ))}
          <button data-testid="crop-rotate-btn" type="button" onClick={() => setTurns((t) => (t + 1) % 4)}
            className="ml-auto px-2.5 py-1 rounded-full text-xs border border-white/[0.08] text-slate-300 hover:text-white inline-flex items-center gap-1"><RotateCw className="h-3.5 w-3.5" /> Girar</button>
        </div>
        <div className="bg-black/40 rounded-lg grid place-items-center overflow-hidden max-h-[60vh]">
          {src && (
            <ReactCrop crop={crop} onChange={(c) => setCrop(c)} onComplete={(c) => setPx(c.width && c.height ? c : null)} aspect={aspect} keepSelection>
              <img ref={imgRef} src={src} alt="Recorte" onLoad={(e) => fit(aspect, e.currentTarget)} className="max-h-[55vh] w-auto object-contain" />
            </ReactCrop>
          )}
        </div>
        <div className="flex gap-2">
          <Button data-testid="crop-cancel-btn" variant="outline" onClick={onCancel} className="flex-1 bg-transparent border-white/[0.08]">Cancelar</Button>
          <Button data-testid="crop-send-btn" onClick={send} disabled={!src} className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold"><Send className="h-4 w-4 mr-1.5" /> Enviar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
