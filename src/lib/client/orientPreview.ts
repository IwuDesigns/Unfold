import { isIdentity, orientedSize, type Orientation } from "../shared/transform";

const MAX_PREVIEW = 2400;

/**
 * Render a flipped / rotated preview of an image URL in the browser, using the
 * same rotate-then-mirror order as the server. Returns an object URL.
 */
export async function orientPreview(src: string, w: number, h: number, o: Orientation): Promise<string> {
  if (isIdentity(o)) return src;
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, MAX_PREVIEW / Math.max(w, h));
  const dw = Math.round(w * k);
  const dh = Math.round(h * k);
  const out = orientedSize(dw, dh, o);
  const canvas = document.createElement("canvas");
  canvas.width = out.width;
  canvas.height = out.height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  // Canvas transforms apply to the drawing in reverse: rotate first, then mirror.
  ctx.translate(out.width / 2, out.height / 2);
  ctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
  ctx.rotate((o.rotate * Math.PI) / 180);
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.92));
  if (!blob) throw new Error("Preview failed");
  return URL.createObjectURL(blob);
}
