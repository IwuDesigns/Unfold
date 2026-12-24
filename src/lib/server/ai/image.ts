/** Plain RGB image, values 0..1, row-major HWC. */
export type RGB = { w: number; h: number; data: Float32Array };

export function blank(w: number, h: number): RGB {
  return { w, h, data: new Float32Array(w * h * 3) };
}

export function flipX(im: RGB): RGB {
  const out = blank(im.w, im.h);
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++) {
      const s = (y * im.w + x) * 3;
      const d = (y * im.w + (im.w - 1 - x)) * 3;
      out.data[d] = im.data[s];
      out.data[d + 1] = im.data[s + 1];
      out.data[d + 2] = im.data[s + 2];
    }
  return out;
}

export function transpose(im: RGB): RGB {
  const out = blank(im.h, im.w);
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++) {
      const s = (y * im.w + x) * 3;
      const d = (x * im.h + y) * 3;
      out.data[d] = im.data[s];
      out.data[d + 1] = im.data[s + 1];
      out.data[d + 2] = im.data[s + 2];
    }
  return out;
}

/** Bilinear resample. Good enough for the small work canvases used here. */
export function resize(im: RGB, w: number, h: number): RGB {
  if (w === im.w && h === im.h) return { w, h, data: im.data.slice() };
  // Box-average first when shrinking a lot, to avoid aliasing.
  let src = im;
  while (src.w >= w * 2 && src.h >= h * 2) src = half(src);
  const out = blank(w, h);
  const sx = src.w / w;
  const sy = src.h / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(src.h - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(src.h - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(src.w - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(src.w - 1, x0 + 1);
      const tx = fx - x0;
      for (let c = 0; c < 3; c++) {
        const a = src.data[(y0 * src.w + x0) * 3 + c];
        const b = src.data[(y0 * src.w + x1) * 3 + c];
        const d = src.data[(y1 * src.w + x0) * 3 + c];
        const e = src.data[(y1 * src.w + x1) * 3 + c];
        out.data[(y * w + x) * 3 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
      }
    }
  }
  return out;
}

function half(im: RGB): RGB {
  const w = im.w >> 1;
  const h = im.h >> 1;
  const out = blank(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        const i = (2 * y * im.w + 2 * x) * 3 + c;
        out.data[(y * w + x) * 3 + c] =
          (im.data[i] + im.data[i + 3] + im.data[i + im.w * 3] + im.data[i + im.w * 3 + 3]) / 4;
      }
  return out;
}

/** Copy `src` into `dst` at (left, top). */
export function paste(dst: RGB, src: RGB, left: number, top: number) {
  for (let y = 0; y < src.h; y++) {
    const dy = top + y;
    if (dy < 0 || dy >= dst.h) continue;
    for (let x = 0; x < src.w; x++) {
      const dx = left + x;
      if (dx < 0 || dx >= dst.w) continue;
      const s = (y * src.w + x) * 3;
      const d = (dy * dst.w + dx) * 3;
      dst.data[d] = src.data[s];
      dst.data[d + 1] = src.data[s + 1];
      dst.data[d + 2] = src.data[s + 2];
    }
  }
}

export function fromRGBA(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): RGB {
  const out = blank(w, h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    out.data[i * 3] = rgba[j] / 255;
    out.data[i * 3 + 1] = rgba[j + 1] / 255;
    out.data[i * 3 + 2] = rgba[j + 2] / 255;
  }
  return out;
}

export function toRGBA(im: RGB): Uint8ClampedArray {
  const out = new Uint8ClampedArray(im.w * im.h * 4);
  for (let i = 0, j = 0; i < im.w * im.h; i++, j += 4) {
    out[j] = im.data[i * 3] * 255 + 0.5;
    out[j + 1] = im.data[i * 3 + 1] * 255 + 0.5;
    out[j + 2] = im.data[i * 3 + 2] * 255 + 0.5;
    out[j + 3] = 255;
  }
  return out;
}
