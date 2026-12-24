import { blank, type RGB } from "./image";

/**
 * Free AI upscale with Real-ESRGAN General x4v3 (runs on this
 * server). The model takes fixed 128×128 tiles and returns 512×512, so the
 * image is processed in overlapping tiles and only each tile's centre is
 * kept, which hides tile seams.
 */

export const ESRGAN_TILE = 128;
export const ESRGAN_SCALE = 4;
const PAD = 12; // overlap on each side, in input pixels
const INNER = ESRGAN_TILE - 2 * PAD;

/** tile: CHW 3×128×128 in 0..1. Returns CHW 3×512×512 in 0..1. */
export type SuperRes = (tile: Float32Array) => Promise<Float32Array>;

/**
 * Receives each tile's full 4× output (HWC RGB, 512×512, origin ox,oy in 4×
 * space, may extend past the image) and the region it owns [bx, bx+bw) ×
 * [by, by+bh) in 4× space. Used to resample on the fly.
 */
export type TileSink = (tile: Float32Array, ox: number, oy: number, bx: number, by: number, bw: number, bh: number) => void;

export function tileCount(w: number, h: number) {
  return Math.ceil(w / INNER) * Math.ceil(h / INNER);
}

export async function upscale4x(
  im: RGB,
  run: SuperRes,
  onProgress?: (done: number, total: number) => void,
  /** Skip tiles whose owned region (input coords) needs no upscaling. */
  skip?: (x: number, y: number, w: number, h: number) => boolean,
  sink?: TileSink,
): Promise<RGB> {
  const T = ESRGAN_TILE;
  const S = ESRGAN_SCALE;
  const TS = T * S;
  const out = sink ? blank(0, 0) : blank(im.w * S, im.h * S);
  const total = tileCount(im.w, im.h);
  let done = 0;
  onProgress?.(0, total);
  const tile = new Float32Array(3 * T * T);
  const hwc = sink ? new Float32Array(TS * TS * 3) : null;

  for (let ty = 0; ty < im.h; ty += INNER)
    for (let tx = 0; tx < im.w; tx += INNER) {
      const ow = Math.min(INNER, im.w - tx);
      const oh = Math.min(INNER, im.h - ty);
      if (skip?.(tx, ty, ow, oh)) {
        onProgress?.(++done, total);
        continue;
      }
      // Source window (clamped at edges, replicating border pixels).
      const x0 = tx - PAD;
      const y0 = ty - PAD;
      for (let y = 0; y < T; y++) {
        const sy = Math.min(im.h - 1, Math.max(0, y0 + y));
        for (let x = 0; x < T; x++) {
          const sx = Math.min(im.w - 1, Math.max(0, x0 + x));
          const s = (sy * im.w + sx) * 3;
          const d = y * T + x;
          tile[d] = im.data[s];
          tile[T * T + d] = im.data[s + 1];
          tile[2 * T * T + d] = im.data[s + 2];
        }
      }
      const r = await run(tile);

      if (sink && hwc) {
        for (let i = 0; i < TS * TS; i++) {
          hwc[i * 3] = clamp01(r[i]);
          hwc[i * 3 + 1] = clamp01(r[TS * TS + i]);
          hwc[i * 3 + 2] = clamp01(r[2 * TS * TS + i]);
        }
        sink(hwc, x0 * S, y0 * S, tx * S, ty * S, ow * S, oh * S);
      } else {
        // Keep the centre (owned region) of the result.
        for (let y = 0; y < oh * S; y++)
          for (let x = 0; x < ow * S; x++) {
            const s = (y + PAD * S) * TS + (x + PAD * S);
            const d = ((ty * S + y) * out.w + tx * S + x) * 3;
            out.data[d] = clamp01(r[s]);
            out.data[d + 1] = clamp01(r[TS * TS + s]);
            out.data[d + 2] = clamp01(r[2 * TS * TS + s]);
          }
      }
      onProgress?.(++done, total);
    }
  return out;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
