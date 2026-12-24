import type { Pixels } from "./pixels";
import { seam } from "./texture";

/**
 * Continue a scene to the right with other full-height slices of itself, the
 * way a panorama is pieced together: each slice is chosen to fit what is
 * already there and joined along the least visible line. Heights stay as they
 * are, so sky meets sky and ground meets ground. Unlike flipped copies it has
 * no axis of symmetry. Null when nothing fits well enough.
 * `plate` is the scene without its subject, `blocked` where that surely is, `kept`
 * the picture with only that taken from `plate`. Returns
 * the continuation, starting `margin` before the end, and how far it takes over there.
 */
export function continueScene(kept: Pixels, plate: Pixels, blocked: Uint8Array, guessed: Float32Array, pw: number, ph: number, gap: number): { w: number; margin: number; data: Uint8Array; cover: Float32Array } | null {
  const { w, h } = plate;
  // Choose on a copy a quarter of the working size.
  const K = 4;
  const sw = Math.floor(pw / K);
  const sh = Math.floor(ph / K);
  const clean = small(plate, sw, sh);
  const real = small(kept, sw, sh);
  const [stop, poor] = [new Uint8Array(sw * sh), new Float32Array(sw)];
  for (let y = 0; y < sh * K; y++)
    for (let x = 0; x < sw * K; x++) {
      if (blocked[y * pw + x]) stop[Math.floor(y / K) * sw + Math.floor(x / K)] = 1;
      poor[Math.floor(x / K)] += guessed[y * pw + x] / (K * K * sh);
    }
  // How busy each height is: among branches a join vanishes, in a smooth sky it shows.
  const busy = Float32Array.from({ length: sh }, (_, y) => {
    let s = 0;
    for (let x = 1; x < sw; x++) for (let c = 0; c < 3; c++) s += (clean[(y * sw + x) * 3 + c] - clean[(y * sw + x - 1) * 3 + c]) ** 2 / (sw - 1);
    return s;
  });
  const O = Math.max(8, Math.round(sw * 0.2));
  const need = Math.ceil((gap * sw) / w);
  const total = O + need;

  type Piece = { at: number; src: number; dir: 1 | -1; line: Int32Array };
  const pieces: Piece[] = [];
  // What is there so far: the picture's own end, then slices of the clean scene.
  const now = new Float32Array((total + sw) * sh * 3);
  for (let y = 0; y < sh; y++) for (let x = 0; x < O; x++) for (let c = 0; c < 3; c++) now[(y * (total + sw) + x) * 3 + c] = real[(y * sw + sw - O + x) * 3 + c];
  let map = { src: sw - O, dir: 1 as 1 | -1, at: 0 };
  const uses = new Float32Array(sw);
  for (let x = sw - O; x < sw; x++) uses[x] = 1;
  let end = O;
  const past = Int32Array.from({ length: sh }, (_, y) => {
    let a = O - 1;
    while (a >= 0 && !stop[y * sw + sw - O + a]) a--;
    return Math.min(O - 1, a + 1);
  });
  while (end < total) {
    const at = end - O;
    let best: { cost: number; piece: Piece; len: number; fit: number; shows: number; bad: number } | null = null;
    for (const dir of [1, -1] as const)
      for (let u = 0; u < sw; u++) {
        const len = dir === 1 ? sw - u : u + 1;
        if (len < O * 2) continue;
        // Never an exact reflection (nor the very same strip) of what's there.
        const here = map.src + map.dir * (at - map.at);
        if (dir === map.dir ? Math.abs(u - here) < O * 0.5 : dir * (here - u) > -O && dir * (here - u) / 2 < O * 1.5) continue;
        const cost = (a: number, y: number) => {
          let s = 0;
          for (let c = 0; c < 3; c++) s += (now[(y * (total + sw) + at + a) * 3 + c] - clean[(y * sw + u + dir * a) * 3 + c]) ** 2;
          return s;
        };
        // Rather not through the subject; where it reaches past the join, the join moves to its outline.
        const line = seam(O, sh, (a, y) => cost(a, y) + (at === 0 && stop[y * sw + sw - O + a] ? 0.02 : 0));
        if (at === 0) for (let y = 0; y < sh; y++) line[y] = Math.max(line[y], past[y]);
        let fit = 0;
        let shows = 0;
        for (let y = 0; y < sh; y++) {
          const v = cost(line[y], y);
          fit += v / sh;
          shows += Math.min(1, v / (4 * busy[y] + 0.004)) / sh;
        }
        let [used, bad] = [0, 0];
        const n = Math.min(len, total - at);
        for (let i = 0; i < n; i++) {
          used += uses[u + dir * i] / n;
          bad += poor[u + dir * i] / n;
        }
        const total_ = fit + 0.01 * used + 0.06 * bad + 0.004 * (need / len) + (dir === -1 ? 0.001 : 0);
        if (!best || total_ < best.cost) best = { cost: total_, piece: { at, src: u, dir, line }, len, fit, shows, bad };
      }
    // A visible join, or one onto mostly guessed scenery, would be worse than a flipped copy.
    if (!best || best.fit + 0.03 * best.bad > 0.047 || (best.shows > 0.5 && best.fit > 0.017)) return null;
    const p = best.piece;
    for (let y = 0; y < sh; y++)
      for (let x = p.line[y]; x < best.len; x++) for (let c = 0; c < 3; c++) now[(y * (total + sw) + at + x) * 3 + c] = clean[(y * sw + p.src + p.dir * x) * 3 + c];
    for (let i = 0; i < best.len; i++) uses[p.src + p.dir * i]++;
    pieces.push(p);
    map = { src: p.src, dir: p.dir, at };
    end = at + best.len;
  }

  // The same at full size.
  const f = w / sw;
  const margin = Math.round(O * f);
  const W = margin + gap;
  const out = new Float32Array(W * h * 3);
  const cover = new Float32Array(W * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < margin; x++) for (let c = 0; c < 3; c++) out[(y * W + x) * 3 + c] = kept.data[(y * w + w - margin + x) * 3 + c];
  for (const p of pieces) {
    const X0 = Math.round(p.at * f);
    const S0 = p.dir === 1 ? Math.round(p.src * f) : Math.min(w - 1, Math.round((p.src + 1) * f) - 1);
    const edge = Float32Array.from({ length: h }, (_, y) => {
      const v = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / h - 0.5));
      const a = Math.floor(v);
      return (p.line[a] + (p.line[Math.min(sh - 1, a + 1)] - p.line[a]) * (v - a) + 0.5) * f;
    });
    // Light rarely agrees exactly: take the difference along the join and let it fade out.
    const R = Math.max(4, Math.round(w * 0.012));
    const off = new Float32Array(h * 3);
    for (let y = 0; y < h; y++) {
      const e = Math.round(edge[y]);
      let n = 0;
      for (let i = -R; i <= R; i++) {
        const [x, s] = [X0 + e + i, S0 + p.dir * (e + i)];
        if (x < 0 || x >= Math.min(W, X0 + margin) || s < 0 || s >= w) continue;
        n++;
        for (let c = 0; c < 3; c++) off[y * 3 + c] += out[(y * W + x) * 3 + c] - plate.data[(y * w + s) * 3 + c];
      }
      for (let c = 0; c < 3; c++) off[y * 3 + c] = Math.max(-30, Math.min(30, off[y * 3 + c] / Math.max(1, n)));
    }
    const even = blurColumn(blurColumn(off, h, R * 2), h, R * 2);
    const D = w * 0.22;
    for (let y = 0; y < h; y++)
      for (let x = Math.max(0, Math.floor(edge[y]) - 1); X0 + x < W; x++) {
        const s = S0 + p.dir * x;
        if (s < 0 || s >= w) break;
        const k = Math.min(1, Math.max(0, (x - edge[y] + 1.5) / 3));
        if (!k) continue;
        const q = (y * W + X0 + x) * 3;
        const keep = Math.exp(-Math.max(0, x - edge[y]) / D);
        for (let c = 0; c < 3; c++) out[q + c] = out[q + c] * (1 - k) + (plate.data[(y * w + s) * 3 + c] + even[y * 3 + c] * keep) * k;
        cover[q / 3] = Math.max(cover[q / 3], k);
      }
    if (p !== pieces[0]) continue;
    // Where the subject is cut off by the edge its fade shows the new part, also before the join.
    for (let y = 0; y < h; y++)
      for (let x = Math.max(0, Math.round(margin - w * 0.17)); x < edge[y]; x++) {
        const s = S0 + p.dir * x;
        for (let c = 0; c < 3; c++) out[(y * W + x) * 3 + c] = plate.data[(y * w + s) * 3 + c] + even[y * 3 + c];
      }
  }
  return { w: W, margin, data: Uint8Array.from(out, (v) => Math.min(255, Math.max(0, Math.round(v)))), cover };
}

function blurColumn(v: Float32Array, h: number, r: number) {
  const out = new Float32Array(v.length);
  for (let c = 0; c < 3; c++) {
    let [s, n] = [0, 0];
    for (let y = -r; y < h; y++) {
      if (y + r < h) [s, n] = [s + v[(y + r) * 3 + c], n + 1];
      if (y - r - 1 >= 0) [s, n] = [s - v[(y - r - 1) * 3 + c], n - 1];
      if (y >= 0) out[y * 3 + c] = s / n;
    }
  }
  return out;
}

/** Averaged-down copy, 0..1. */
function small(im: Pixels, sw: number, sh: number) {
  const out = new Float32Array(sw * sh * 3);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const [x0, x1, y0, y1] = [Math.floor((x * im.w) / sw), Math.floor(((x + 1) * im.w) / sw), Math.floor((y * im.h) / sh), Math.floor(((y + 1) * im.h) / sh)];
      const n = Math.max(1, (x1 - x0) * (y1 - y0)) * 255;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) for (let c = 0; c < 3; c++) out[(y * sw + x) * 3 + c] += im.data[(v * im.w + u) * 3 + c] / n;
    }
  return out;
}
