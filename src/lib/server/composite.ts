import sharp from "sharp";
import type { PlacementLayout } from "../shared/geometry";
import { encodeMasterPng } from "./encode";

const ease = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c); // smoothstep
};

/** Alpha mask for the original: opaque, fading to 0 only along open edges. */
function featherMask(width: number, height: number, f: number, open: PlacementLayout["open"]) {
  const alpha = Buffer.alloc(width * height);
  const col = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    let a = 1;
    if (open.left) a = Math.min(a, ease(x / f));
    if (open.right) a = Math.min(a, ease((width - 1 - x) / f));
    col[x] = a;
  }
  for (let y = 0; y < height; y++) {
    let rowA = 1;
    if (open.top) rowA = Math.min(rowA, ease(y / f));
    if (open.bottom) rowA = Math.min(rowA, ease((height - 1 - y) / f));
    const base = y * width;
    for (let x = 0; x < width; x++) alpha[base + x] = Math.round(Math.min(rowA, col[x]) * 255);
  }
  return alpha;
}

/**
 * Lay the full-resolution original (resampled once, never stretched) on top of
 * an extended background of the final size. Only a thin band along edges that
 * meet extended content is feathered; everything else is the original as-is.
 */
export async function compositeOriginal(background: Buffer, source: Buffer, layout: PlacementLayout, feather: number) {
  const original = await sharp(source)
    .removeAlpha()
    .resize(layout.width, layout.height, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .raw()
    .toBuffer();

  const alpha = featherMask(layout.width, layout.height, Math.max(1, feather), layout.open);
  const rgba = Buffer.alloc(layout.width * layout.height * 4);
  for (let i = 0, j = 0, k = 0; i < alpha.length; i++, j += 3, k += 4) {
    rgba[k] = original[j];
    rgba[k + 1] = original[j + 1];
    rgba[k + 2] = original[j + 2];
    rgba[k + 3] = alpha[i];
  }

  const img = sharp(background).composite([
    { input: rgba, raw: { width: layout.width, height: layout.height, channels: 4 }, left: layout.left, top: layout.top },
  ]);
  const { data, info } = await encodeMasterPng(img);
  return { data, width: info.width, height: info.height };
}

/** Raw single-channel ramp. `t` is 0 at the seam and 1 at the far edge. */
export function ramp(
  width: number,
  height: number,
  axis: "x" | "y",
  seamAtStart: boolean,
  fn: (t: number) => number,
) {
  const out = Buffer.alloc(width * height);
  const len = axis === "x" ? width : height;
  const lut = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const d = seamAtStart ? i : len - 1 - i;
    lut[i] = Math.round(Math.min(1, Math.max(0, fn(len > 1 ? d / (len - 1) : 0))) * 255);
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[y * width + x] = lut[axis === "x" ? x : y];
  }
  return out;
}

export { ease };
