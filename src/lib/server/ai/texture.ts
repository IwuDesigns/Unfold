/**
 * Continue a background's own texture (stars, dots, grain, clouds of noise)
 * to the right, at full size, from real pieces of it. Image quilting (Efros &
 * Freeman 2001): each piece is chosen to agree with what is already there and
 * joined along the least visible line, so nothing is blended or softened.
 */
export type Layer = { w: number; h: number; data: Float32Array };

/**
 * `src`: the background's detail (0 = its smooth colour); `take`: 1 where it
 * is really that, and pieces may come from. Returns a layer `margin + gap` wide whose first `margin`
 * columns lie over the right end of `src`. Null if there's no clean piece.
 */
export function continueTexture(src: Layer, take: Uint8Array, margin: number, gap: number): Layer | null {
  const { w, h } = src;
  const W = margin + gap;
  const Q = Math.max(1, Math.round(h / 560)); // candidates are compared on a smaller copy first
  const small = shrink(src, take, Q);
  const { sw, sh } = small;
  const from = small.ok;

  // The largest piece that still leaves plenty of places to take it from.
  const bad = integral(sw, sh, (p) => (from[p] ? 0 : 1));
  const power = integral(sw, sh, (p) => small.v[p * 3] ** 2 + small.v[p * 3 + 1] ** 2 + small.v[p * 3 + 2] ** 2);
  let places: number[] = [];
  let b = 0;
  for (const size of [60, 46, 34, 24, 16]) {
    if (size > sw || size > sh) continue;
    b = size;
    places = [];
    for (let y = 0; y + b <= sh; y++) for (let x = 0; x + b <= sw; x++) if (!bad(x, y, b, b)) places.push(y * sw + x);
    if (places.length > Math.max(1500, sw * sh * 0.04)) break;
  }
  if (!places.length) return null;
  // A piece far busier than usual isn't texture but a stray bit of the subject.
  const usual = places.map((p) => power(...spot(p, sw), b, b)).sort((p, q) => p - q);
  // Does its strength differ from place to place (dots growing across the picture)? If not, there's nothing to keep to.
  const varies = usual[Math.floor(usual.length * 0.9)] > 2 * usual[Math.floor(usual.length * 0.1)] ? 0.9 : 0;
  // Where the pattern happens to run out at the edge, it must not stay blank across the whole side.
  const least = usual[Math.floor(usual.length * 0.35)] / (b * b);
  const calm = places.filter((p) => power(...spot(p, sw), b, b) <= 6 * usual[usual.length >> 1]);
  if (calm.length > places.length * 0.5) places = calm;
  const B = b * Q;
  const o = Math.max(4, Math.round(b * 0.27));
  const O = o * Q;
  const step = B - O;

  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const byRow: number[][] = Array.from({ length: sh }, () => []);
  for (const p of places) byRow[Math.floor(p / sw)].push(p);
  const pick = (row: number, reach: number) => {
    for (let k = 0; k < 12; k++) {
      const y = Math.round(row + (rand() * 2 - 1) * reach);
      if (y >= 0 && y < sh && byRow[y].length) return byRow[y][Math.floor(rand() * byRow[y].length)];
    }
    return places[Math.floor(rand() * places.length)];
  };

  // Small copy of what is known so far: the picture's own margin, then each new piece.
  const cw = Math.ceil(W / Q) + b;
  const known = new Uint8Array(cw * (sh + b));
  const seen = new Float32Array(cw * (sh + b) * 3);
  const shift = Math.floor((w - margin) / Q);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < Math.floor(margin / Q); x++) {
      const p = y * sw + shift + x;
      if (shift + x >= sw || !from[p]) continue; // right beside the subject its glow hides the texture
      known[y * cw + x] = 1;
      for (let c = 0; c < 3; c++) seen[(y * cw + x) * 3 + c] = small.v[p * 3 + c];
    }
  const mismatch = (at: number[], values: Float32Array, cand: number, stop: number) => {
    let s = 0;
    for (let i = 0; i < at.length; i++) {
      const p = (cand + at[i]) * 3;
      const [a, d, e] = [small.v[p] - values[i * 3], small.v[p + 1] - values[i * 3 + 1], small.v[p + 2] - values[i * 3 + 2]];
      s += a * a + d * d + e * e;
      if (s > stop) return s;
    }
    return s;
  };

  // Does it have a pattern that must line up (dots, weave), or is it scattered (stars, grain)?
  const strip: number[] = [];
  for (let y = 0; y < b; y++) for (let x = 0; x < b; x++) if (x < o || y < o) strip.push(y * sw + x);
  const ratios: number[] = [];
  for (let t = 0; t < 14; t++) {
    const p = places[Math.floor(rand() * places.length)];
    const values = Float32Array.from({ length: strip.length * 3 }, (_, i) => small.v[(p + strip[Math.floor(i / 3)]) * 3 + (i % 3)]);
    const own = values.reduce((s, v) => s + v * v, 0);
    if (own <= 1e-9) continue;
    let best = Infinity;
    for (let n = 0; n < 500; n++) {
      const q = pick(Math.floor(p / sw), sh * 0.15);
      if (Math.abs((q % sw) - (p % sw)) < o && Math.abs(Math.floor(q / sw) - Math.floor(p / sw)) < o) continue;
      best = Math.min(best, mismatch(strip, values, q, best));
    }
    ratios.push(best / own);
  }
  ratios.sort((p, q) => p - q);
  const pattern = ratios.length > 0 && ratios[ratios.length >> 1] < 0.5;

  // A pattern keeps the strength (dot size) it has at the edge, row by row.
  const half = b >> 1;
  const strength = (x: number, y: number, rows: number) => power(x, y, b, rows) / (b * rows);
  const atEdge = edgeStrength(small.v, from, sw, sh, b);
  const faint = 0.02 * (power(0, 0, sw, sh) / (sw * sh)) + 1e-9;

  const uses = new Float32Array(sw * sh);
  const out = new Float32Array(W * h * 3);
  const all = power(0, 0, sw, sh) / Math.max(1, sw * sh - bad(0, 0, sw, sh));
  for (let X = 0; X < W; X += step)
    for (let Y = 0; Y < h; Y += step) {
      const x0 = X / Q;
      const y0 = Y / Q;
      const at: number[] = [];
      const vals: number[] = [];
      for (let y = 0; y < b && y0 + y < sh; y++)
        for (let x = 0; x < b; x++) {
          const p = (y0 + y) * cw + x0 + x;
          if (!known[p]) continue;
          at.push(y * sw + x);
          vals.push(seen[p * 3], seen[p * 3 + 1], seen[p * 3 + 2]);
        }
      const values = Float32Array.from(vals);
      const middle = (c: number) => c + (b >> 1) * sw + (b >> 1);
      const tries: { c: number; s: number }[] = [];
      if (pattern) {
        const goals = [0, half].map((d) => average(atEdge, y0 + d, y0 + d + half)).map((g) => swell(g, least, X / step));
        for (let n = 0; n < 2500; n++) {
          const c = places[Math.floor(rand() * places.length)];
          const [u, v] = spot(c, sw);
          let s = 0.15 * Math.abs(v - y0) / sh + 0.03 * uses[middle(c)];
          goals.forEach((g, i) => (s += varies * Math.abs(Math.log((strength(u, v + i * half, half) + faint) / (g + faint)))));
          tries.push({ c, s });
        }
        tries.sort((p, q) => p.s - q.s);
        tries.length = 600;
        const own = Math.max(values.reduce((s, v) => s + v * v, 0), 0.3 * goals[0] * at.length) + faint * at.length;
        const fit = (c: number) => (1.5 * mismatch(at, values, c, Infinity)) / Math.max(1e-9, own);
        for (const t of tries) t.s += fit(t.c);
        tries.sort((p, q) => p.s - q.s);
        // Slide the best ones around: lines and dots must meet exactly.
        for (const t of tries.slice(0, 6)) {
          const [u, v] = spot(t.c, sw);
          const rest = t.s - fit(t.c);
          for (let dy = -6; dy <= 6; dy++)
            for (let dx = -6; dx <= 6; dx++) {
              if (u + dx < 0 || v + dy < 0 || u + dx + b > sw || v + dy + b > sh || bad(u + dx, v + dy, b, b)) continue;
              const c = (v + dy) * sw + u + dx;
              tries.push({ c, s: rest + fit(c) });
            }
        }
        tries.sort((p, q) => p.s - q.s);
      } else {
        // Keep as many stars as the picture has: first draw how busy this piece is, then what fits.
        const goal = power(...spot(pick(y0, sh * 0.15), sw), b, b);
        for (let n = 0; n < 240; n++) {
          const c = pick(y0, sh * 0.25);
          tries.push({ c, s: Math.abs(power(...spot(c, sw), b, b) - goal) });
        }
        tries.sort((p, q) => p.s - q.s);
        tries.length = 50;
        for (const t of tries) t.s = mismatch(at, values, t.c, Infinity) / Math.max(1, at.length) + all * 0.6 * uses[middle(t.c)];
        tries.sort((p, q) => p.s - q.s);
      }

      // Line the best few up to the pixel.
      let [bx, by] = spot(tries[0].c, sw).map((v) => v * Q);
      if (pattern && Q > 1 && at.length) {
        let best = Infinity;
        const points: number[] = [];
        for (let y = 0; y < B && Y + y < h; y += 3)
          for (let x = (y / 3) % 3; x < B && X + x < W; x += 3) {
            const own = X + x < margin ? take[(Y + y) * w + w - margin + X + x] : 0;
            if (own || (X > 0 && x < O) || (Y > 0 && y < O)) points.push(x, y, own);
          }
        for (const t of tries.slice(0, 4)) {
          const [tx, ty] = spot(t.c, sw).map((v) => v * Q);
          for (let dy = -Q; dy <= Q; dy++)
            for (let dx = -Q; dx <= Q; dx++) {
              const u = tx + dx;
              const v = ty + dy;
              if (u < 0 || v < 0 || u + B > w || v + B > h) continue;
              let s = 0;
              for (let i = 0; i < points.length && s < best; i += 3) {
                const p = ((v + points[i + 1]) * w + u + points[i]) * 3;
                const [x, y] = [X + points[i], Y + points[i + 1]];
                const [ref, q] = points[i + 2] ? [src.data, (y * w + w - margin + x) * 3] : [out, (y * W + x) * 3];
                for (let c = 0; c < 3; c++) s += (src.data[p + c] - ref[q + c]) ** 2;
              }
              if (s < best) [best, bx, by] = [s, u, v];
            }
        }
      }
      bx = Math.min(bx, w - B);
      by = Math.min(by, h - B);
      for (let y = 0; y < b; y++) for (let x = 0; x < b; x++) uses[Math.min(sh - 1, Math.floor(by / Q) + y) * sw + Math.min(sw - 1, Math.floor(bx / Q) + x)]++;

      const gapAt = (x: number, y: number) => {
        if (X + x >= W || Y + y >= h) return 0;
        const p = ((by + y) * w + bx + x) * 3;
        const q = ((Y + y) * W + X + x) * 3;
        return (src.data[p] - out[q]) ** 2 + (src.data[p + 1] - out[q + 1]) ** 2 + (src.data[p + 2] - out[q + 2]) ** 2;
      };
      const cutX = X ? seam(O, B, gapAt) : null;
      const cutY = Y ? seam(O, B, (a, l) => gapAt(l, a)) : null;
      for (let y = 0; y < B && Y + y < h; y++)
        for (let x = 0; x < B && X + x < W; x++) {
          if ((cutX && x < cutX[y]) || (cutY && y < cutY[x])) continue;
          const p = ((by + y) * w + bx + x) * 3;
          const q = ((Y + y) * W + X + x) * 3;
          for (let c = 0; c < 3; c++) out[q + c] = src.data[p + c];
        }
      for (let y = 0; y < b && y0 + y < sh; y++)
        for (let x = 0; x < b && (x0 + x + 1) * Q <= W; x++) {
          const p = (y0 + y) * cw + x0 + x;
          known[p] = 1;
          for (let c = 0; c < 3; c++) {
            let s = 0;
            for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) s += out[((Y + y * Q + j) * W + X + x * Q + i) * 3 + c];
            seen[p * 3 + c] = s / (Q * Q);
          }
        }
    }
  return { w: W, h, data: out };
}

const spot = (p: number, w: number): [number, number] => [p % w, Math.floor(p / w)];

/** Strength of the texture per row near the right end, filled in where the subject covers it. */
function edgeStrength(v: Float32Array, ok: Uint8Array, sw: number, sh: number, b: number) {
  const sum = new Float64Array(sh);
  const n = new Float64Array(sh);
  for (let y = 0; y < sh; y++)
    for (let x = Math.max(0, sw - b); x < sw; x++) {
      const p = y * sw + x;
      if (!ok[p]) continue;
      sum[y] += v[p * 3] ** 2 + v[p * 3 + 1] ** 2 + v[p * 3 + 2] ** 2;
      n[y]++;
    }
  const out = new Float32Array(sh).fill(-1);
  const r = b >> 2;
  for (let y = 0; y < sh; y++) {
    let [s, k] = [0, 0];
    for (let j = Math.max(0, y - r); j <= Math.min(sh - 1, y + r); j++) {
      s += sum[j];
      k += n[j];
    }
    if (k > b * r * 0.5) out[y] = s / k;
  }
  let last = -1;
  for (let y = 0; y <= sh; y++) {
    if (y < sh && out[y] < 0) continue;
    const from = last >= 0 ? out[last] : y < sh ? out[y] : 0;
    const to = y < sh ? out[y] : from;
    for (let j = last + 1; j < y; j++) out[j] = from + ((to - from) * (j - last)) / (y - last);
    last = y;
  }
  return out;
}

/** Let a pattern that has faded out grow back little by little, `n` pieces from the picture. */
function swell(now: number, least: number, n: number) {
  if (now >= least || n === 0) return now;
  const start = Math.max(now, least * 0.35); // tiny dots straight away
  return start * (least / start) ** Math.min(1, (n - 1) / 5);
}

function average(v: Float32Array, from: number, to: number) {
  let s = 0;
  for (let y = from; y < to; y++) s += v[Math.min(v.length - 1, y)];
  return s / (to - from);
}

/** Least visible line through a band `wide` across and `long` long: per step along, how far across. */
export function seam(wide: number, long: number, cost: (across: number, along: number) => number) {
  const sum = new Float64Array(wide * long);
  for (let l = 0; l < long; l++)
    for (let a = 0; a < wide; a++) {
      let before = 0;
      if (l) {
        before = sum[(l - 1) * wide + a];
        if (a > 0) before = Math.min(before, sum[(l - 1) * wide + a - 1]);
        if (a < wide - 1) before = Math.min(before, sum[(l - 1) * wide + a + 1]);
      }
      sum[l * wide + a] = before + cost(a, l);
    }
  const path = new Int32Array(long);
  for (let l = long - 1; l >= 0; l--) {
    const from = l === long - 1 ? 0 : Math.max(0, path[l + 1] - 1);
    const to = l === long - 1 ? wide - 1 : Math.min(wide - 1, path[l + 1] + 1);
    let best = from;
    for (let a = from; a <= to; a++) if (sum[l * wide + a] < sum[l * wide + best]) best = a;
    path[l] = best;
  }
  return path;
}

function shrink(src: Layer, ok: Uint8Array, Q: number) {
  const sw = Math.floor(src.w / Q);
  const sh = Math.floor(src.h / Q);
  const v = new Float32Array(sw * sh * 3);
  const good = new Uint8Array(sw * sh).fill(1);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++)
      for (let j = 0; j < Q; j++)
        for (let i = 0; i < Q; i++) {
          const p = (y * Q + j) * src.w + x * Q + i;
          if (!ok[p]) good[y * sw + x] = 0;
          for (let c = 0; c < 3; c++) v[(y * sw + x) * 3 + c] += src.data[p * 3 + c] / (Q * Q);
        }
  return { sw, sh, v, ok: good };
}

/** Fast sums over rectangles (x, y, w, h). */
function integral(w: number, h: number, value: (p: number) => number) {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s[(y + 1) * (w + 1) + x + 1] = value(y * w + x) + s[y * (w + 1) + x + 1] + s[(y + 1) * (w + 1) + x] - s[y * (w + 1) + x];
  return (x: number, y: number, rw: number, rh: number) => s[(y + rh) * (w + 1) + x + rw] - s[y * (w + 1) + x + rw] - s[(y + rh) * (w + 1) + x] + s[y * (w + 1) + x];
}
