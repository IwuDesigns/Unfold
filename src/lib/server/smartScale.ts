import sharp from "sharp";
import { shapeStretch } from "../shared/geometry";
import { encodeMasterPng } from "./encode";

/**
 * Smart Scale — content-aware scaling (seam insertion, Avidan & Shamir 2007).
 *
 * Fills the screen exactly with nothing cropped and nothing generated. Instead
 * of stretching the whole picture, it finds low-detail paths through the image
 * (sky, sea, plain background) and widens only those, so subjects and edges
 * keep their true proportions.
 *
 * Seams are found on a small working copy (fast), which yields a smooth
 * column-remapping field. That field is applied to the full-resolution pixels,
 * so detailed regions stay at 1:1 sharpness and only seam regions are widened.
 * If the image needs to get taller rather than wider, everything is done on
 * the image rotated by 90°.
 */

const WORK_MAX = 420;
const PENALTY = 4; // discourages (but allows) widening the same path twice
const PROTECT = 14; // weight of the "near edges" protection map

export async function smartScale(source: Buffer, srcW: number, srcH: number, targetW: number, targetH: number) {
  const need = targetW / targetH / (srcW / srcH);
  const vertical = need < 1;
  const factor = shapeStretch(srcW, srcH, targetW, targetH);

  let base = sharp(source).removeAlpha();
  if (vertical) base = sharp(await base.rotate(90).png({ compressionLevel: 1 }).toBuffer());
  const { data: rgb, info } = await base.raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;

  let pixels = rgb;
  let outW = W;
  if (factor > 1.005) {
    const ks = Math.min(1, WORK_MAX / Math.max(W, H));
    const ww = Math.max(8, Math.round(W * ks));
    const wh = Math.max(8, Math.round(H * ks));
    const gray = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } })
      .resize(ww, wh, { fit: "fill" })
      .greyscale()
      .blur(0.8)
      .raw()
      .toBuffer();
    const mapW = Math.round(ww * factor);
    const map = seamInsertMap(gray, ww, wh, mapW);
    outW = Math.round(W * factor);
    pixels = applyMap(rgb, W, H, map, ww, wh, mapW, outW);
  }

  let widened = await sharp(pixels, { raw: { width: outW, height: H, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
  if (vertical) widened = await sharp(widened).rotate(270).png({ compressionLevel: 1 }).toBuffer();

  // Shapes now match; this is a uniform resize to the exact pixel size.
  const finalW = vertical ? H : outW;
  const img = sharp(widened).resize(targetW, targetH, { fit: "fill", kernel: sharp.kernel.lanczos3 });
  const { data, info: out } = await encodeMasterPng(img);
  return { data, width: out.width, height: out.height, scale: targetW / finalW, factor, vertical };
}

/** Per-row map (h × targetW) from output column to fractional source column. */
function seamInsertMap(gray: Buffer, w: number, h: number, targetW: number) {
  let curW = w;
  let map = new Float32Array(h * w);
  let lum = new Float32Array(h * w);
  let pen = new Float32Array(h * w);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      map[y * w + x] = x;
      lum[y * w + x] = gray[y * w + x];
    }

  let remaining = targetW - w;
  while (remaining > 0) {
    // Insert at most ~45% per round; later rounds avoid already-widened paths.
    const k = Math.min(remaining, Math.max(1, Math.floor(curW * 0.45)));
    const cost = protectMap(lum, curW, h);
    for (let i = 0; i < cost.length; i++) cost[i] += pen[i];
    const seams = findSeams(lum, cost, curW, h, k);
    const newW = curW + k;
    const nMap = new Float32Array(h * newW);
    const nLum = new Float32Array(h * newW);
    const nPen = new Float32Array(h * newW);
    const mark = new Uint8Array(curW);
    for (let y = 0; y < h; y++) {
      mark.fill(0);
      for (let s = 0; s < k; s++) mark[seams[s * h + y]] = 1;
      let o = y * newW;
      const r = y * curW;
      for (let x = 0; x < curW; x++) {
        nMap[o] = map[r + x];
        nLum[o] = lum[r + x];
        nPen[o] = pen[r + x] + (mark[x] ? PENALTY : 0);
        o++;
        if (mark[x]) {
          const nx = Math.min(x + 1, curW - 1);
          nMap[o] = (map[r + x] + map[r + nx]) / 2;
          nLum[o] = (lum[r + x] + lum[r + nx]) / 2;
          nPen[o] = PENALTY;
          o++;
        }
      }
    }
    map = nMap;
    lum = nLum;
    pen = nPen;
    curW = newW;
    remaining -= k;
  }
  return map;
}

/** Find k lowest-energy vertical seams by repeated removal (indices in input coords). */
function findSeams(lum: Float32Array, pen: Float32Array, w: number, h: number, k: number) {
  const vals = Float32Array.from(lum);
  const pens = Float32Array.from(pen);
  const idx = new Int32Array(h * w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) idx[y * w + x] = x;
  const E = new Float32Array(h * w);
  const M = new Float32Array(h * w);
  const seams = new Int32Array(k * h);
  const path = new Int32Array(h);
  let cw = w;

  for (let s = 0; s < k; s++) {
    // Forward energy DP: cost of the new edges a seam would create, plus
    // per-pixel protection / penalty. Stride stays w as pixels are removed.
    for (let x = 0; x < cw; x++) {
      const l = x > 0 ? x - 1 : x;
      const r = x < cw - 1 ? x + 1 : x;
      M[x] = Math.abs(vals[r] - vals[l]) + pens[x];
    }
    for (let y = 1; y < h; y++) {
      const row = y * w;
      const p = row - w;
      for (let x = 0; x < cw; x++) {
        const l = x > 0 ? x - 1 : x;
        const r = x < cw - 1 ? x + 1 : x;
        const cU = Math.abs(vals[row + r] - vals[row + l]);
        let best = M[p + x] + cU;
        let dir = 0;
        if (x > 0) {
          const cL = M[p + x - 1] + cU + Math.abs(vals[p + x] - vals[row + l]);
          if (cL < best) {
            best = cL;
            dir = -1;
          }
        }
        if (x < cw - 1) {
          const cR = M[p + x + 1] + cU + Math.abs(vals[p + x] - vals[row + r]);
          if (cR < best) {
            best = cR;
            dir = 1;
          }
        }
        M[row + x] = best + pens[row + x];
        E[row + x] = dir;
      }
    }
    // Backtrack.
    let bx = 0;
    const last = (h - 1) * w;
    for (let x = 1; x < cw; x++) if (M[last + x] < M[last + bx]) bx = x;
    for (let y = h - 1; y >= 0; y--) {
      path[y] = bx;
      if (y > 0) bx += E[y * w + bx];
    }
    // Record & remove.
    for (let y = 0; y < h; y++) {
      const r = y * w;
      const x = path[y];
      seams[s * h + y] = idx[r + x];
      vals.copyWithin(r + x, r + x + 1, r + cw);
      pens.copyWithin(r + x, r + x + 1, r + cw);
      idx.copyWithin(r + x, r + x + 1, r + cw);
    }
    cw--;
  }
  return seams;
}

/**
 * Protection map: local density of edges (box-blurred gradient). Flat areas
 * *inside* objects (a white moon, a face) sit near strong edges and so get
 * protected, while open sky or sea far from detail stays cheap to widen.
 */
function protectMap(lum: Float32Array, w: number, h: number) {
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = lum[y * w + Math.min(w - 1, x + 1)] - lum[y * w + Math.max(0, x - 1)];
      const gy = lum[Math.min(h - 1, y + 1) * w + x] - lum[Math.max(0, y - 1) * w + x];
      g[i] = Math.abs(gx) + Math.abs(gy);
    }
  const r = Math.max(2, Math.round(Math.min(w, h) / 14));
  const tmp = new Float32Array(w * h);
  // two box-blur passes ≈ gaussian
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += g[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = acc / (2 * r + 1);
        acc += g[y * w + Math.min(w - 1, x + r + 1)] - g[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        g[y * w + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
  for (let i = 0; i < g.length; i++) g[i] *= PROTECT;
  return g;
}

/** Resample full-resolution RGB through the (smoothly interpolated) seam map. */
function applyMap(rgb: Buffer, W: number, H: number, map: Float32Array, ww: number, wh: number, mapW: number, outW: number) {
  const out = Buffer.alloc(outW * H * 3);
  const rowMap = new Float32Array(mapW);
  const sx = W / ww;
  for (let Y = 0; Y < H; Y++) {
    const wy = Math.min(wh - 1, Math.max(0, ((Y + 0.5) * wh) / H - 0.5));
    const y0 = Math.floor(wy);
    const y1 = Math.min(wh - 1, y0 + 1);
    const fy = wy - y0;
    for (let i = 0; i < mapW; i++) rowMap[i] = map[y0 * mapW + i] * (1 - fy) + map[y1 * mapW + i] * fy;
    const rowIn = Y * W * 3;
    const rowOut = Y * outW * 3;
    for (let X = 0; X < outW; X++) {
      const wx = Math.min(mapW - 1, Math.max(0, ((X + 0.5) * mapW) / outW - 0.5));
      const x0 = Math.floor(wx);
      const x1 = Math.min(mapW - 1, x0 + 1);
      const m = rowMap[x0] + (rowMap[x1] - rowMap[x0]) * (wx - x0);
      const s = Math.min(W - 1, Math.max(0, (m + 0.5) * sx - 0.5));
      const a = Math.floor(s);
      const b = Math.min(W - 1, a + 1);
      const f = s - a;
      const ia = rowIn + a * 3;
      const ib = rowIn + b * 3;
      const o = rowOut + X * 3;
      out[o] = rgb[ia] + (rgb[ib] - rgb[ia]) * f;
      out[o + 1] = rgb[ia + 1] + (rgb[ib + 1] - rgb[ia + 1]) * f;
      out[o + 2] = rgb[ia + 2] + (rgb[ib + 2] - rgb[ia + 2]) * f;
    }
  }
  return out;
}
