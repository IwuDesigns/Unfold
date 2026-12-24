import type { RGB } from "./image";

/**
 * For every masked pixel of `target` (soft AI paint), find a real spot of
 * `source` that looks alike; compared blurred, so softness is never matched.
 * (PatchMatch, Barnes et al. 2009.) Neighbours tend to agree on the same shift.
 */
export function nearestPatches(target: RGB, mask: Uint8Array, source: RGB, usable: Uint8Array, nx: Int32Array, ny: Int32Array) {
  const { w, h } = target;
  const sw = source.w;
  const sh = source.h;
  const R = 4; // patches are 9×9, read at every second pixel

  // Patch centres: the whole patch must be real background, if there is enough of it.
  let ok: Uint8Array = centres(usable, sw, sh, R);
  let list = indices(ok);
  if (list.length < 400) {
    ok = usable;
    list = indices(ok);
  }
  if (!list.length) return false;

  const guideT = soften(target);
  const guideS = soften(source);
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const todo = indices(mask);
  const best = new Float32Array(w * h);

  const cost = (x: number, y: number, u: number, v: number, stop: number) => {
    let s = Math.abs(v - y) * 0.0015; // sky stays up, ground stays down
    for (let j = -R; j <= R; j += 2) {
      const ty = y + j;
      const sy = v + j;
      if (ty < 0 || ty >= h || sy < 0 || sy >= sh) {
        if (ty >= 0 && ty < h) s += 0.15;
        continue;
      }
      for (let i = -R; i <= R; i += 2) {
        const tx = x + i;
        const sx = u + i;
        if (tx < 0 || tx >= w) continue;
        if (sx < 0 || sx >= sw) {
          s += 0.03;
          continue;
        }
        const t = (ty * w + tx) * 3;
        const q = (sy * sw + sx) * 3;
        for (let c = 0; c < 3; c++) {
          const g = guideT[t + c] - guideS[q + c];
          s += g * g;
        }
      }
      if (s >= stop) return s;
    }
    return s;
  };
  for (const p of todo) {
    if (nx[p] < 0 || !ok[ny[p] * sw + nx[p]]) {
      const q = list[Math.floor(rand() * list.length)];
      nx[p] = q % sw;
      ny[p] = (q / sw) | 0;
    }
  }
  for (let round = 0; round < 4; round++) {
    if (round === 0) for (const p of todo) best[p] = cost(p % w, (p / w) | 0, nx[p], ny[p], Infinity);
    const step = round % 2 ? -1 : 1;
    for (let n = step === 1 ? 0 : todo.length - 1; n >= 0 && n < todo.length; n += step) {
      const p = todo[n];
      const x = p % w;
      const y = (p / w) | 0;
      // Following the neighbour keeps texture whole, so a new spot must be clearly better.
      const attempt = (u: number, v: number, bar = 0.8) => {
        if (u < 0 || v < 0 || u >= sw || v >= sh || !ok[v * sw + u] || (u === nx[p] && v === ny[p])) return;
        const c = cost(x, y, u, v, best[p] * bar);
        if (c < best[p] * bar) {
          best[p] = c;
          nx[p] = u;
          ny[p] = v;
        }
      };
      if (x - step >= 0 && x - step < w && mask[p - step]) attempt(nx[p - step] + step, ny[p - step], 1.1);
      if (y - step >= 0 && y - step < h && mask[p - step * w]) attempt(nx[p - step * w], ny[p - step * w] + step, 1.1);
      for (let r = Math.max(sw, sh); r >= 1; r >>= 1)
        attempt(nx[p] + Math.round((rand() * 2 - 1) * r), ny[p] + Math.round((rand() * 2 - 1) * r));
    }
  }
  return true;
}

function indices(m: Uint8Array) {
  const out: number[] = [];
  for (let i = 0; i < m.length; i++) if (m[i]) out.push(i);
  return out;
}

/** 1 where no unusable pixel lies within r. */
function centres(usable: Uint8Array, w: number, h: number, r: number) {
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      sum[(y + 1) * (w + 1) + x + 1] = (usable[y * w + x] ? 0 : 1) + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [x0, y0, x1, y1] = [Math.max(0, x - r), Math.max(0, y - r), Math.min(w, x + r + 1), Math.min(h, y + r + 1)];
      out[y * w + x] = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0] ? 0 : 1;
    }
  return out;
}

const soften = (im: RGB) => boxBlur(im.data, im.w, im.h, 2);

/** Box blur, averaging only over pixels where `inside` is set (all by default). */
export function boxBlur(data: Float32Array, w: number, h: number, r: number, inside?: Uint8Array) {
  const pass = (src: Float32Array, weight: Float32Array, len: number, lines: number, step: number, stride: number) => {
    const out = new Float32Array(src.length);
    const outW = new Float32Array(weight.length);
    for (let l = 0; l < lines; l++) {
      let [n, s0, s1, s2] = [0, 0, 0, 0];
      const add = (i: number, k: number) => {
        if (i < 0 || i >= len) return;
        const p = l * stride + i * step;
        n += weight[p] * k;
        s0 += src[p * 3] * k;
        s1 += src[p * 3 + 1] * k;
        s2 += src[p * 3 + 2] * k;
      };
      for (let i = 0; i < r; i++) add(i, 1);
      for (let i = 0; i < len; i++) {
        add(i + r, 1);
        add(i - r - 1, -1);
        const p = l * stride + i * step;
        outW[p] = n;
        out[p * 3] = s0;
        out[p * 3 + 1] = s1;
        out[p * 3 + 2] = s2;
      }
    }
    return [out, outW] as const;
  };
  const weight = new Float32Array(w * h).fill(1);
  const src = data.slice();
  if (inside)
    for (let p = 0; p < w * h; p++)
      if (!inside[p]) {
        weight[p] = 0;
        src[p * 3] = src[p * 3 + 1] = src[p * 3 + 2] = 0;
      }
  const [a, aw] = pass(src, weight, w, h, 1, w);
  const [b, bw] = pass(a, aw, h, w, w, 1);
  for (let p = 0; p < w * h; p++) for (let c = 0; c < 3; c++) b[p * 3 + c] = bw[p] > 0.5 ? b[p * 3 + c] / bw[p] : 0;
  return b;
}

