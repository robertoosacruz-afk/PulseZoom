import { shapeUrl } from "@/components/editor/Shapes";
// Canvas helpers for the photo editor. Coordinates are fractions of the image (0-1) so edits survive any display size.
export const loadImg = (src) => new Promise((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = reject;
  i.src = src;
});

export const toUrl = (canvas, type = "image/jpeg") => new Promise((r) => canvas.toBlob((b) => r(URL.createObjectURL(b)), type, 0.92));

export function drawStrokes(ctx, strokes, W, H) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width * W;
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
    if (s.points.length === 1) ctx.lineTo(s.points[0][0] * W + 0.5, s.points[0][1] * H);
    ctx.stroke();
  }
}

export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

function drawItem(ctx, it, W, H, shapes) {
  const size = it.size * W;
  if (it.kind === "shape") {
    const img = shapes[it.id];
    if (img) ctx.drawImage(img, it.x * W - size / 2, it.y * H - size / 2, size, size);
    return;
  }
  ctx.font = it.kind === "emoji" ? `${size}px ${EMOJI_FONT}` : `bold ${size}px "Manrope", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = it.text.split("\n");
  lines.forEach((ln, i) => {
    const y = it.y * H + (i - (lines.length - 1) / 2) * size * 1.15;
    if (it.kind === "text") {
      ctx.lineWidth = size * 0.14;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.strokeText(ln, it.x * W, y);
      ctx.fillStyle = it.color;
    }
    ctx.fillText(ln, it.x * W, y);
  });
}

// Full-resolution canvas of the photo with drawings, emojis and texts burned in.
export async function flatten(src, strokes, items) {
  const img = await loadImg(src);
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  drawStrokes(ctx, strokes, W, H);
  const shapes = {};
  await Promise.all(items.filter((it) => it.kind === "shape").map(async (it) => { shapes[it.id] = await loadImg(shapeUrl(it.shape, it.color)); }));
  items.forEach((it) => drawItem(ctx, it, W, H, shapes));
  return c;
}

export async function rotateQuarter(src, turns) {
  const img = await loadImg(src);
  const c = document.createElement("canvas");
  const side = turns % 2 === 1;
  c.width = side ? img.naturalHeight : img.naturalWidth;
  c.height = side ? img.naturalWidth : img.naturalHeight;
  const ctx = c.getContext("2d");
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return toUrl(c, "image/png");
}

// `crop` in percent of the image.
export async function cropPercent(src, crop) {
  const img = await loadImg(src);
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round((crop.width / 100) * W));
  c.height = Math.max(1, Math.round((crop.height / 100) * H));
  c.getContext("2d").drawImage(img, (crop.x / 100) * W, (crop.y / 100) * H, c.width, c.height, 0, 0, c.width, c.height);
  return toUrl(c, "image/png");
}
