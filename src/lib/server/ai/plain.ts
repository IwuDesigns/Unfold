import type { RGB } from "./image";
import type { Pixels } from "./pixels";
import { boxBlur } from "./synth";
import { continueTexture, seam, type Layer } from "./texture";

/**
 * A subject on a plain background (studio dark, starry black, dotted paper):
 * the sides must be that background and nothing else. Its smooth colour and
 * light carry on from the edge, and on top goes its own texture, pieced
 * together from real parts of it (texture.ts): stars stay stars, dots stay
 * dots, rough stays rough.
 */
export type Plain = {
  /** Everything that isn't background, faint glow and stray feathers included. */
  subject: Uint8Array;
  /** Where not to take texture from: the subject, its surroundings and stray bits of it. */
  avoid: Uint8Array;
  /** The background's smooth colour everywhere, the subject taken out (0..1). */
  base: Float32Array;
  /** How far (rows) light may even out past the edge; small where fades must carry on as they are. */
  spread: number;
  /** The subject includes thin things drawn on the background. */
  ink?: boolean;
};

/** Returns null when the background near the open edges has shapes in it. */
export function plainBackground(pic: RGB, found: Uint8Array, open: [boolean, boolean], flat = false): Plain | null {
  const { w, h } = pic;
  // What stands out from the smooth background, at a fine and at a coarse scale.
  const standsOut = (blur: number, limit: number) => {
    const soft = boxBlur(pic.data, w, h, blur);
    let subject: Uint8Array = found.slice();
    let sides = rows(pic, subject);
    for (let round = 0; round < 2; round++) {
      const out = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) {
        const y = Math.floor(p / w);
        const k = (p % w) / (w - 1);
        let d = 0;
        for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(soft[p * 3 + c] - sides[0][y * 3 + c] * (1 - k) - sides[1][y * 3 + c] * k));
        out[p] = d > limit ? 1 : 0;
      }
      subject = grow(out, w, h, 4);
      for (let p = 0; p < subject.length; p++) subject[p] |= found[p];
      sides = rows(pic, subject);
    }
    return { subject, sides };
  };

  const band = Math.round(w * 0.2);
  const inBand = (p: number) => (open[0] && p % w < band) || (open[1] && p % w >= w - band);
  const even = boxBlur(pic.data, w, h, 4);
  const broad = boxBlur(even, w, h, 14);
  // Fine first: it also catches a dim wing tip. If a pattern hooks up with the
  // subject that way (dots all around it), judge at a scale where dots even out.
  for (const [blur, limit] of [[1, 0.09], [4, 0.07]]) {
    const { subject, sides } = standsOut(blur, limit);
    // Parts that stand out but hang on to the subject (a wing tip, cloth) are the subject.
    const own = reach(subject, found, w, h);
    // Plain means: beside the subject there are no other shapes (texture is fine),
    // enough is visible to know that, and it changes gently from top to bottom.
    let [n, seen, extra, busy] = [0, 0, 0, 0];
    for (let p = 0; p < w * h; p++) {
      if (!inBand(p)) continue;
      n++;
      if (found[p]) continue;
      if (own[p]) {
        extra++;
        continue;
      }
      seen++;
      let d = 0;
      for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(even[p * 3 + c] - broad[p * 3 + c]));
      if (d > 0.035) busy++;
    }
    let step = 0;
    for (const s of [0, 1])
      if (open[s]) for (let y = 12; y < h; y++) for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(sides[s][y * 3 + c] - sides[s][(y - 12) * 3 + c]));
    if (seen < n * 0.35 || extra > n * 0.2 || busy > seen * 0.03 || step > 0.07) continue;
    return { subject: own, avoid: notTexture(subject, own, w, h), ...lighting(pic, own, open) };
  }

  // Bold but small things all over (polka dots, snow, confetti) are texture too.
  const soft = boxBlur(pic.data, w, h, 1);
  const ground = ownColour(pic, found);
  const marks = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const g = Math.floor(p / w) * 3;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(soft[p * 3 + c] - ground[g + c]));
    marks[p] = d > 0.09 && !found[p] ? 1 : 0;
  }
  const own = found.slice();
  let [n, extra, big, few] = [0, 0, 0, 0];
  for (const g of groups(marks, w, h)) {
    const xs = g.map((p) => p % w);
    const ys = g.map((p) => Math.floor(p / w));
    const size = Math.max(ys.reduce((a, b) => Math.max(a, b)) - ys.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b)) - xs.reduce((a, b) => Math.min(a, b)));
    const touches = g.some((p) => found[p - 1] || found[p + 1] || found[p - w] || found[p + w]);
    if (touches) for (const p of g) own[p] = 1;
    else if (size > h * 0.035) big += g.filter(inBand).length;
    else few++;
    if (touches) extra += g.filter(inBand).length;
  }
  let seen = 0;
  for (let p = 0; p < w * h; p++)
    if (inBand(p)) {
      n++;
      if (!found[p]) seen++;
    }
  let step = 0;
  for (let y = 12; y < h; y++) for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(ground[y * 3 + c] - ground[(y - 12) * 3 + c]));
  if (few < 25 || seen < n * 0.35 || extra > n * 0.1 || big > seen * 0.005 || step > 0.07) return gradient(pic, found, open) ?? (flat ? null : drawnOn(pic, found, open));
  const roomy = [16, 8].map((k) => grow(own, w, h, k)).find((m) => m.reduce((a, v) => a + 1 - v, 0) > w * h * 0.3);
  return { subject: own, avoid: roomy ?? own, ...lighting(pic, own, open) };
}

/** Rows a gradient may even out by: hardly any. */
const SOFT = 6;

/** The background's light and how to carry it on: faint light evens out, a real gradient stays a gradient. */
function lighting(pic: RGB, own: Uint8Array, open: [boolean, boolean]) {
  const { w, h } = pic;
  const base = smoothBase(pic, own);
  let range = 0;
  for (const s of [0, 1])
    for (let c = 0; c < 3 && open[s]; c++) {
      const v = Array.from({ length: h }, (_, y) => base[(y * w + s * (w - 1)) * 3 + c]).sort((a, b) => a - b);
      range = Math.max(range, v[Math.floor(h * 0.97)] - v[Math.floor(h * 0.03)]);
    }
  return { base, spread: range > 0.12 ? SOFT : 140 };
}

/**
 * Backgrounds whose colour changes a lot but softly: gradients, dark fades at
 * the top and bottom, vignettes, glows. Told by the absence of edges: a soft
 * change bends slowly, a shape has a border. Shapes that stand free belong to
 * the subject; one that runs off an open side means it's a scene (null).
 */
function gradient(pic: RGB, found: Uint8Array, open: [boolean, boolean]): Plain | null {
  const { w, h } = pic;
  const soft = boxBlur(pic.data, w, h, 1);
  const K = 3;
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      let d = 0;
      for (let c = 0; c < 3; c++) {
        const v = 2 * soft[p * 3 + c];
        if (x >= K && x < w - K) d = Math.max(d, Math.abs(v - soft[(p - K) * 3 + c] - soft[(p + K) * 3 + c]));
        if (y >= K && y < h - K) d = Math.max(d, Math.abs(v - soft[(p - K * w) * 3 + c] - soft[(p + K * w) * 3 + c]));
      }
      edge[p] = d > 0.07 ? 1 : 0;
    }
  const own = found.slice();
  for (const g of groups(grow(edge, w, h, 2), w, h)) {
    let [x0, x1, y0, y1, touches] = [w, 0, h, 0, false];
    for (const p of g) {
      const x = p % w;
      const y = Math.floor(p / w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      if (found[p]) touches = true;
    }
    if (!touches && Math.max(x1 - x0, y1 - y0) < h * 0.035) continue; // a star, a speck: texture
    if (!touches && ((open[0] && x0 <= 4) || (open[1] && x1 >= w - 5))) return null;
    for (const p of g) own[p] = 1;
  }
  fillHoles(own, w, h);

  const band = Math.round(w * 0.12);
  let [n, free] = [0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!((open[0] && x < band) || (open[1] && x >= w - band))) continue;
      n++;
      if (!own[y * w + x]) free++;
    }
  if (free < n * 0.45) return null;
  const roomy = [16, 8].map((k) => grow(own, w, h, k)).find((m) => m.reduce((a, v) => a + 1 - v, 0) > w * h * 0.25);
  // Follow the fade closely, so none of it is mistaken for texture.
  const first = smoothBase(pic, own, 5);
  const rest = smoothBase({ w, h, data: pic.data.map((v, i) => v - first[i]) }, own, 5);
  return { subject: own, avoid: roomy ?? own, base: first.map((v, i) => v + rest[i]), spread: SOFT };
}

/**
 * A plain sheet with thin things drawn on it (lines, labels, sketches), also
 * where they run off the edge: the sheet is the background, all ink the subject.
 */
function drawnOn(pic: RGB, found: Uint8Array, open: [boolean, boolean]): Plain | null {
  const { w, h } = pic;
  const soft = boxBlur(pic.data, w, h, 1);
  const ground = ownColour(pic, found);
  let sheet: Float32Array = Float32Array.from({ length: w * h * 3 }, (_, i) => ground[Math.floor(i / 3 / w) * 3 + (i % 3)]);
  let ink = new Uint8Array(w * h);
  for (const limit of [0.16, 0.1]) {
    ink = Uint8Array.from({ length: w * h }, (_, p) => (found[p] || [0, 1, 2].some((c) => Math.abs(soft[p * 3 + c] - sheet[p * 3 + c]) > limit) ? 1 : 0));
    if (limit > 0.1) sheet = smoothBase(pic, grow(ink, w, h, 2));
  }
  // What stays of the ink after thinning it by 4 px all round is a thick shape; fine only as part of the subject.
  const thin = grow(ink.map((v) => 1 - v), w, h, 4);
  const thick = grow(thin.map((v) => 1 - v), w, h, 4);
  const own = reach(ink, found, w, h);
  const band = Math.round(w * 0.2);
  const chunk = h / 16;
  const free = new Float32Array(16);
  let [n, big, step] = [0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!((open[0] && x < band) || (open[1] && x >= w - band))) continue;
      const p = y * w + x;
      n++;
      if (!ink[p]) free[Math.min(15, Math.floor(y / chunk))]++;
      else if (thick[p] && !own[p] && !found[p]) big++;
    }
  for (let y = 12; y < h; y++) for (const x of [0, w - 1]) for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(sheet[(y * w + x) * 3 + c] - sheet[((y - 12) * w + x) * 3 + c]));
  const least = free.reduce((a, v) => Math.min(a, v)) / (n / 16);
  if (least < 0.45 || big > n * 0.01 || step > 0.07) return null;
  const wide = grow(ink, w, h, 2);
  const roomy = [10, 5].map((k) => grow(ink, w, h, k)).find((m) => m.reduce((a, v) => a + 1 - v, 0) > w * h * 0.2);
  return { subject: wide, avoid: roomy ?? wide, ...lighting(pic, wide, open), ink: true };
}

/** Also set what is completely enclosed. */
function fillHoles(m: Uint8Array, w: number, h: number) {
  const rim = new Uint8Array(w * h);
  const open = m.map((v) => 1 - v);
  for (let p = 0; p < w * h; p++) if (open[p] && (p < w || p >= w * (h - 1) || p % w === 0 || p % w === w - 1)) rim[p] = 1;
  const outside = reach(open, rim, w, h);
  for (let p = 0; p < w * h; p++) if (!outside[p]) m[p] = 1;
}

/** The commonest colour of each stretch of rows: the ground between the dots. */
function ownColour(pic: RGB, found: Uint8Array) {
  const { w, h } = pic;
  const out = new Float32Array(h * 3);
  for (let y = 0; y < h; y++)
    for (let c = 0; c < 3; c++) {
      const v: number[] = [];
      for (let j = Math.max(0, y - 8); j <= Math.min(h - 1, y + 8); j += 2) for (let x = j % 3; x < w; x += 3) if (!found[j * w + x]) v.push(pic.data[(j * w + x) * 3 + c]);
      v.sort((a, b) => a - b);
      out[y * 3 + c] = v.length ? v[v.length >> 1] : y ? out[(y - 1) * 3 + c] : 0;
    }
  return out;
}

/** Connected groups of set pixels. */
export function groups(m: Uint8Array, w: number, h: number) {
  const done = new Uint8Array(w * h);
  const all: number[][] = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || done[s]) continue;
    const part = [s];
    done[s] = 1;
    for (let i = 0; i < part.length; i++) {
      const p = part[i];
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < w * h && m[q] && !done[q]) {
          done[q] = 1;
          part.push(q);
        }
    }
    all.push(part);
  }
  return all;
}

/** The subject with some room around it, and separate bits too big to be a star or a dot. */
function notTexture(standsOut: Uint8Array, own: Uint8Array, w: number, h: number): Uint8Array {
  const core = own.slice();
  const left = standsOut.map((v, p) => (v && !own[p] ? 1 : 0));
  // Each was grown by 4 px, so a star is about 100.
  for (const g of groups(left, w, h)) if (g.length > 260) for (const p of g) core[p] = 1;
  const free = (m: Uint8Array) => m.reduce((n, v) => n + 1 - v, 0);
  for (const r of [24, 14, 6]) {
    const out = grow(core, w, h, r);
    if (free(out) > free(own) * 0.5) return out;
  }
  return own;
}

/** Smooth colour of the background; where the subject is, from ever wider around it. */
function smoothBase(pic: RGB, subject: Uint8Array, finest = 12) {
  const { w, h } = pic;
  const masked = new Float32Array(w * h * 3);
  const weight = new Float32Array(w * h * 3);
  for (let p = 0; p < w * h; p++)
    if (!subject[p])
      for (let c = 0; c < 3; c++) {
        masked[p * 3 + c] = pic.data[p * 3 + c];
        weight[p * 3 + c] = 1;
      }
  const out = new Float32Array(w * h * 3);
  const trust = new Float32Array(w * h);
  for (const r of [finest, 30, 80, 200, 500]) {
    const twice = (d: Float32Array) => boxBlur(boxBlur(d, w, h, r), w, h, r);
    const a = twice(masked);
    const n = twice(weight);
    for (let p = 0; p < w * h; p++) {
      if (n[p * 3] < 1e-4) continue;
      const take = Math.min(1, n[p * 3] / 0.35) * (1 - trust[p]);
      for (let c = 0; c < 3; c++) out[p * 3 + c] += (a[p * 3 + c] / n[p * 3]) * take;
      trust[p] += take;
    }
  }
  for (let p = 0; p < w * h; p++) if (trust[p] > 0) for (let c = 0; c < 3; c++) out[p * 3 + c] /= trust[p];
  return out;
}

/**
 * Draw everything right of the original, plus `margin` columns over its right
 * end (needed where a cut-off subject fades out). `placed` is the original at
 * its final size, `w`×`h` the size of `plain`. Also says, per row, from which
 * column on the new background takes over (the least visible place).
 */
export function drawBeside(placed: Pixels, plain: Plain, w: number, h: number, margin: number, gap: number) {
  const { w: PW, h: H } = placed;
  const kx = w / PW;
  const ky = h / H;
  const base = (x: number, y: number, c: number) => {
    const x0 = Math.min(w - 1, Math.max(0, Math.floor(x)));
    const y0 = Math.min(h - 1, Math.max(0, Math.floor(y)));
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = Math.min(1, Math.max(0, x - x0));
    const ty = Math.min(1, Math.max(0, y - y0));
    const b = plain.base;
    return (b[(y0 * w + x0) * 3 + c] * (1 - tx) + b[(y0 * w + x1) * 3 + c] * tx) * (1 - ty) + (b[(y1 * w + x0) * 3 + c] * (1 - tx) + b[(y1 * w + x1) * 3 + c] * tx) * ty;
  };
  const detail: Layer = { w: PW, h: H, data: new Float32Array(PW * H * 3) };
  const ok = new Uint8Array(PW * H);
  const clear = grow(plain.subject, w, h, 3);
  const source = new Uint8Array(PW * H);
  for (let Y = 0; Y < H; Y++)
    for (let X = 0; X < PW; X++) {
      const [x, y] = [(X + 0.5) * kx - 0.5, (Y + 0.5) * ky - 0.5];
      const p = Y * PW + X;
      const near = Math.min(h - 1, Math.floor((Y + 0.5) * ky)) * w + Math.min(w - 1, Math.floor((X + 0.5) * kx));
      ok[p] = clear[near] ? 0 : 1;
      source[p] = plain.avoid[near] ? 0 : ok[p];
      for (let c = 0; c < 3; c++) detail.data[p * 3 + c] = placed.data[p * 3 + c] - base(x, y, c) * 255;
    }
  const texture = continueTexture(detail, source, margin, gap);

  // Past the edge the light spreads out: the further, the more it evens out from top to bottom.
  const levels = [0, 0.07, 0.18, 0.43, 1].map((k) => {
    const r = Math.round(k * plain.spread);
    let v = Float32Array.from({ length: h * 3 }, (_, i) => plain.base[(Math.floor(i / 3) * w + w - 1) * 3 + (i % 3)]);
    for (let n = 0; n < 2 && r; n++) v = blurRows(v, h, r);
    return v;
  });
  // A curved or slanted fade keeps its direction for a while and then levels off, so it doesn't bend at the edge.
  const reachOut = w * 0.15;
  let trend = new Float32Array(h * 3);
  // ...but never to a colour the background doesn't have.
  const [least, most] = [[1, 1, 1], [0, 0, 0]];
  for (let i = 0; i < plain.base.length; i++) {
    least[i % 3] = Math.min(least[i % 3], plain.base[i]);
    most[i % 3] = Math.max(most[i % 3], plain.base[i]);
  }
  if (plain.spread === SOFT) {
    const m = Math.round(w * 0.04);
    for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) trend[y * 3 + c] = (plain.base[(y * w + w - 1) * 3 + c] - plain.base[(y * w + w - 1 - m) * 3 + c]) / m;
    for (let n = 0; n < 2; n++) trend = blurRows(trend, h, 8);
  }
  const T = margin + gap;
  const out = new Float32Array(T * H * 3);
  for (let Y = 0; Y < H; Y++) {
    const y = Math.max(0, (Y + 0.5) * ky - 0.5);
    const y0 = Math.min(h - 1, Math.floor(y));
    const y1 = Math.min(h - 1, y0 + 1);
    for (let X = 0; X < T; X++) {
      const q = (Y * T + X) * 3;
      const t = (X - margin) * kx;
      const l = t <= 0 ? 0 : Math.min(levels.length - 1.001, Math.log2(1 + t / 12) * 1.1);
      const onward = reachOut * (1 - Math.exp(-Math.max(0, t) / reachOut));
      const [a, b] = [levels[Math.floor(l)], levels[Math.floor(l) + 1]];
      for (let c = 0; c < 3; c++) {
        const at = (v: Float32Array) => v[y0 * 3 + c] + (v[y1 * 3 + c] - v[y0 * 3 + c]) * (y - y0);
        const v = t <= 0 ? base((PW - margin + X + 0.5) * kx - 0.5, y, c) : Math.min(most[c], Math.max(least[c], at(a) + (at(b) - at(a)) * (l - Math.floor(l)) + at(trend) * onward));
        out[q + c] = v * 255 + (texture ? texture.data[q + c] : 0);
      }
    }
  }

  const wide = Math.min(margin, Math.round(H * 0.03));
  const takeover = seam(wide, H, (a, Y) => {
    const X = PW - wide + a;
    let s = 0;
    // Never through the subject, or anywhere that would cut some of it off.
    if (!ok[Y * PW + X]) return 1e7;
    for (let c = 0; c < 3; c++) s += (out[(Y * T + margin - wide + a) * 3 + c] - placed.data[(Y * PW + X) * 3 + c]) ** 2;
    return s;
  }).map((a, Y) => {
    let last = -1;
    for (let k = a; k < wide; k++) if (!ok[Y * PW + PW - wide + k]) last = k;
    return PW - wide + (last >= 0 ? wide : a);
  });
  return { w: T, data: out, takeover };
}

function blurRows(v: Float32Array, h: number, r: number) {
  const out = new Float32Array(v.length);
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += v[Math.min(h - 1, Math.max(0, y + j)) * 3 + c];
      out[y * 3 + c] = s / (2 * r + 1);
    }
  return out;
}

/** The parts of `m` connected to `from`. */
function reach(m: Uint8Array, from: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(w * h);
  const queue: number[] = [];
  for (let p = 0; p < w * h; p++) if (from[p]) queue.push(p);
  for (const p of queue) out[p] = 1;
  while (queue.length) {
    const p = queue.pop()!;
    const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
      if (q >= 0 && q < w * h && m[q] && !out[q]) {
        out[q] = 1;
        queue.push(q);
      }
  }
  return out;
}

/** Average background colour per row near each edge, filled in where the subject covers it. */
function rows(pic: RGB, subject: Uint8Array): [Float32Array, Float32Array] {
  const { w, h } = pic;
  const one = (left: boolean) => {
    const sum = new Float64Array(h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + (left ? x : w - 1 - x);
        if (subject[p]) continue;
        const k = Math.exp(-x / (w * 0.08));
        for (let c = 0; c < 3; c++) sum[y * 4 + c] += pic.data[p * 3 + c] * k;
        sum[y * 4 + 3] += k;
      }
    return spread(sum, h, [10, 30, 90, h]);
  };
  return [one(true), one(false)];
}

/** Smooth weighted rows (colour sums + weight); wider windows only where narrow ones see too little. */
function spread(sum: Float64Array, h: number, radii: number[]) {
  const out = new Float32Array(h * 3);
  let peak = 1e-9;
  for (let y = 0; y < h; y++) peak = Math.max(peak, sum[y * 4 + 3]);
  let trust: Float32Array = new Float32Array(h);
  for (const r of radii) {
    const next = trust.slice();
    for (let y = 0; y < h; y++) {
      const t = [0, 0, 0, 0];
      for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) {
        const k = 1 - Math.abs(j - y) / (r + 1);
        for (let c = 0; c < 4; c++) t[c] += sum[j * 4 + c] * k;
      }
      if (t[3] <= 0) continue;
      const take = Math.min(1, t[3] / (peak * r * 0.35)) * (1 - trust[y]);
      for (let c = 0; c < 3; c++) out[y * 3 + c] += (t[c] / t[3]) * take;
      next[y] += take;
    }
    trust = next;
  }
  for (let y = 0; y < h; y++) if (trust[y] > 0) for (let c = 0; c < 3; c++) out[y * 3 + c] /= trust[y];
  return out;
}

export function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const pass = (s: Uint8Array, dx: number, dy: number) => {
    const o = new Uint8Array(s.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (s[y * w + x])
          for (let i = -r; i <= r; i++) {
            const xx = x + i * dx;
            const yy = y + i * dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h) o[yy * w + xx] = 1;
          }
    return o;
  };
  return pass(pass(m, 1, 0), 0, 1);
}
