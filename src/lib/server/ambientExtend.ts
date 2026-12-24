import sharp from "sharp";
import type { OverlayOptions } from "sharp";
import { layoutPlacement } from "../shared/geometry";
import type { Placement } from "../shared/types";
import { compositeOriginal, ease, ramp } from "./composite";

/**
 * Ambient Extend: a local, no-AI way to turn the WHOLE wallpaper into a
 * desktop wallpaper. Nothing is cropped and nothing is stretched.
 *
 * The empty sides are filled by continuing the wallpaper outward:
 *  1. Base: a soft, darkened, blurred wash of the wallpaper's own palette.
 *  2. Edge continuation: each row's edge colour is carried outward, so skies,
 *     horizons and gradients flow seamlessly past the border.
 *  3. Texture bleed: a mirrored, softened slice of the edge fades out near the
 *     seam so detail doesn't stop abruptly.
 *  4. Vertical bands (when the original is scaled down) repeat 2 for top/bottom.
 *  5. Fine grain over the extension to avoid gradient banding.
 *  6. The original is composited back on top at full resolution.
 *
 * The background is built at ≤1600 px wide (it's soft by design) and then
 * resampled to the exact target size before the original goes on top.
 */
const WORK_WIDTH = 1600;

export async function ambientExtend(
  source: Buffer,
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  placement: Placement,
) {
  const layout = layoutPlacement(srcW, srcH, targetW, targetH, placement);
  const k = Math.min(1, WORK_WIDTH / targetW);
  const ww = Math.max(2, Math.round(targetW * k));
  const wh = Math.max(2, Math.round(targetH * k));
  const l = {
    left: Math.round(layout.left * k),
    top: Math.round(layout.top * k),
    width: Math.max(2, Math.round(layout.width * k)),
    height: Math.max(2, Math.round(layout.height * k)),
  };
  l.width = Math.min(l.width, ww - l.left);
  l.height = Math.min(l.height, wh - l.top);
  const leftW = l.left;
  const rightW = ww - l.left - l.width;
  const topH = l.top;
  const bottomH = wh - l.top - l.height;

  const placed = await sharp(source).removeAlpha().resize(l.width, l.height, { fit: "fill" }).png().toBuffer();

  // 1. Palette wash
  const base = await sharp(source)
    .removeAlpha()
    .resize(3, 6, { fit: "fill" })
    .resize(ww, wh, { fit: "fill", kernel: sharp.kernel.cubic })
    .modulate({ brightness: 0.85 })
    .png()
    .toBuffer();

  const layers: OverlayOptions[] = [];
  const strip = Math.max(4, Math.round(l.width * 0.06));
  const placedRaw = await sharp(placed).removeAlpha().raw().toBuffer();

  /**
   * Smoothed per-row edge colour carried across `width` px. Averaging a strip
   * and blurring along the edge keeps broad gradients and horizons but drops
   * small details (stars, texture) that would otherwise smear into streaks.
   */
  function rowContinuation(side: "left" | "right", width: number) {
    const x0 = side === "left" ? 0 : l.width - strip;
    const col = new Float32Array(l.height * 3);
    for (let y = 0; y < l.height; y++) {
      let r = 0, g = 0, bl = 0;
      for (let x = x0; x < x0 + strip; x++) {
        const i = (y * l.width + x) * 3;
        r += placedRaw[i];
        g += placedRaw[i + 1];
        bl += placedRaw[i + 2];
      }
      col[y * 3] = r / strip;
      col[y * 3 + 1] = g / strip;
      col[y * 3 + 2] = bl / strip;
    }
    // Crisp near the seam, increasingly calm towards the screen edge.
    const near = gaussian1d(col, l.height, Math.max(2, l.height * 0.012));
    const far = gaussian1d(col, l.height, Math.max(3, l.height * 0.06));
    const out = Buffer.alloc(width * l.height * 3);
    for (let x = 0; x < width; x++) {
      const t = width > 1 ? (side === "left" ? width - 1 - x : x) / (width - 1) : 0;
      const mix = ease(Math.min(1, t * 1.6));
      const shade = 1 - 0.14 * ease(t); // gentle falloff towards the screen edges
      for (let y = 0; y < l.height; y++) {
        const o = (y * width + x) * 3;
        const i = y * 3;
        out[o] = (near[i] + (far[i] - near[i]) * mix) * shade;
        out[o + 1] = (near[i + 1] + (far[i + 1] - near[i + 1]) * mix) * shade;
        out[o + 2] = (near[i + 2] + (far[i + 2] - near[i + 2]) * mix) * shade;
      }
    }
    return sharp(out, { raw: { width, height: l.height, channels: 3 } }).png().toBuffer();
  }

  /** Narrow mirrored, softened edge slice that fades out away from the seam. */
  async function mirrorBleed(side: "left" | "right", room: number) {
    const m = Math.min(room, Math.round(l.width * 0.1));
    if (m < 4) return null;
    const sx = side === "left" ? 0 : l.width - m;
    const rgb = await sharp(placed)
      .extract({ left: sx, top: 0, width: m, height: l.height })
      .flop()
      .blur(Math.max(1, m * 0.12))
      .raw()
      .toBuffer();
    // seam is at the right end for the left side, left end for the right side
    const alpha = ramp(m, l.height, "x", side === "right", (t) => 0.7 * (1 - ease(t)));
    const input = await sharp(rgb, { raw: { width: m, height: l.height, channels: 3 } })
      .joinChannel(alpha, { raw: { width: m, height: l.height, channels: 1 } })
      .png()
      .toBuffer();
    return { input, left: side === "left" ? l.left - m : l.left + l.width, top: l.top };
  }

  if (leftW > 0) {
    layers.push({ input: await rowContinuation("left", leftW), left: 0, top: l.top });
    const b = await mirrorBleed("left", leftW);
    if (b) layers.push(b);
  }
  if (rightW > 0) {
    layers.push({ input: await rowContinuation("right", rightW), left: l.left + l.width, top: l.top });
    const b = await mirrorBleed("right", rightW);
    if (b) layers.push(b);
  }
  layers.push({ input: placed, left: l.left, top: l.top });

  let canvas = await sharp(base).composite(layers).png().toBuffer();

  // 4. Top / bottom bands from the full-width row band (handles corners too).
  if (topH > 0 || bottomH > 0) {
    const vStrip = Math.max(4, Math.round(l.height * 0.04));
    const vLayers: OverlayOptions[] = [];
    for (const side of ["top", "bottom"] as const) {
      const h = side === "top" ? topH : bottomH;
      if (h <= 0) continue;
      const sy = side === "top" ? l.top : l.top + l.height - vStrip;
      const row = await sharp(canvas)
        .extract({ left: 0, top: sy, width: ww, height: vStrip })
        .removeAlpha()
        .resize(ww, 1, { fit: "fill" })
        .raw()
        .toBuffer();
      const near = gaussian1d(Float32Array.from(row), ww, Math.max(2, ww * 0.012));
      const far = gaussian1d(Float32Array.from(row), ww, Math.max(3, ww * 0.06));
      const out = Buffer.alloc(ww * h * 3);
      for (let y = 0; y < h; y++) {
        const t = h > 1 ? (side === "top" ? h - 1 - y : y) / (h - 1) : 0;
        const mix = ease(Math.min(1, t * 1.6));
        const shade = 1 - 0.14 * ease(t);
        for (let x = 0; x < ww; x++) {
          const o = (y * ww + x) * 3;
          const i = x * 3;
          out[o] = (near[i] + (far[i] - near[i]) * mix) * shade;
          out[o + 1] = (near[i + 1] + (far[i + 1] - near[i + 1]) * mix) * shade;
          out[o + 2] = (near[i + 2] + (far[i + 2] - near[i + 2]) * mix) * shade;
        }
      }
      vLayers.push({
        input: await sharp(out, { raw: { width: ww, height: h, channels: 3 } }).png().toBuffer(),
        left: 0,
        top: side === "top" ? 0 : l.top + l.height,
      });
    }
    canvas = await sharp(canvas).composite(vLayers).png().toBuffer();
  }

  // 5. Resample to the exact target size and add fine grain.
  const grain = makeGrainTile(256);
  const background = await sharp(canvas)
    .removeAlpha()
    .resize(targetW, targetH, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .composite([{ input: grain, raw: { width: 256, height: 256, channels: 3 }, tile: true, blend: "soft-light" }])
    .png()
    .toBuffer();

  // 6. Original on top, untouched apart from a soft seam.
  const feather = Math.round(Math.min(240, Math.max(24, layout.width * 0.09)));
  const out = await compositeOriginal(background, source, layout, feather);
  return { ...out, layout };
}

function makeGrainTile(size: number) {
  const buf = Buffer.alloc(size * size * 3);
  let seed = 1234567;
  for (let i = 0; i < size * size; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const v = 128 + ((seed % 21) - 10); // ±10 around mid-grey
    buf[i * 3] = buf[i * 3 + 1] = buf[i * 3 + 2] = v;
  }
  return buf;
}

/** Gaussian blur of an interleaved RGB line of `n` samples (edge-clamped). */
function gaussian1d(src: Float32Array, n: number, sigma: number) {
  const r = Math.ceil(sigma * 3);
  const k = new Float32Array(r * 2 + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const out = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) {
    let a = 0, b = 0, c = 0;
    for (let i = -r; i <= r; i++) {
      const q = Math.min(n - 1, Math.max(0, p + i)) * 3;
      const w = k[i + r];
      a += src[q] * w;
      b += src[q + 1] * w;
      c += src[q + 2] * w;
    }
    out[p * 3] = a;
    out[p * 3 + 1] = b;
    out[p * 3 + 2] = c;
  }
  return out;
}
