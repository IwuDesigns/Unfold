import { flatPlate, hasShapes, printSides, readFlat } from "./flat";
import { resize, transpose, type RGB } from "./image";
import { LAMA_SIZE, type Inpaint } from "./lama";
import { transposePixels, type Pixels } from "./pixels";
import { drawBeside, grow, plainBackground, type Plain } from "./plain";
import { continueScene } from "./slices";
import { boxBlur, nearestPatches } from "./synth";
import { findText } from "./text";

/**
 * Extend a picture sideways (or up and down) without it showing.
 *
 * A small model finds the main subject; it is never drawn into the sides.
 * What goes there depends on the picture:
 *  - Plain background (dark studio, starry black, dotted paper): only that
 *    background carries on: its light from the edge, its texture pieced together
 *    from real parts of it (plain.ts, texture.ts).
 *  - Flat art (posters, prints): the lettering is taken out, the shapes it
 *    covered are completed (flat.ts), and that is repeated outward.
 *  - Lettering is found (text.ts) and never repeated, whatever the picture.
 *  - Scenes: other slices of the scene, without the subject, that fit on
 *    (slices.ts); if none does, a strip of the edge is repeated, flipped every
 *    other time so each runs on from the last.
 * Where the subject itself is cut off by the picture's edge it fades into the
 * background, so there is no line where the original ended.
 *
 * Decisions are made on a 512-px copy; everything is drawn from the
 * original's own pixels at full size (`placed`: the original as it will sit in
 * the result, at `place`).
 */
export async function extendSides(
  original: RGB,
  placed: Pixels,
  targetW: number,
  targetH: number,
  place: { left: number; top: number; width: number; height: number },
  inpaint: Inpaint,
  findSubject: (im: RGB) => Promise<Float32Array>,
  onProgress?: (done: number, total: number) => void,
): Promise<Pixels> {
  if (place.width < targetW - 0.5) return extendRow(original, placed, targetW, place.left, inpaint, findSubject, onProgress);
  const upright = async (im: RGB) => {
    const s = await findSubject(transpose(im));
    return s.map((_, p) => s[(p % im.w) * im.h + Math.floor(p / im.w)]);
  };
  return transposePixels(await extendRow(transpose(original), transposePixels(placed), targetH, place.top, inpaint, upright, onProgress));
}

async function extendRow(
  original: RGB,
  placed: Pixels,
  W: number,
  left: number,
  inpaint: Inpaint,
  findSubject: (im: RGB) => Promise<Float32Array>,
  onProgress?: (done: number, total: number) => void,
): Promise<Pixels> {
  const H = LAMA_SIZE;
  const pw = Math.max(8, Math.round((placed.w * H) / placed.h));
  const right = W - left - placed.w;
  const open: [boolean, boolean] = [left > 0, right > 0];
  const pic = resize(original, pw, H);

  onProgress?.(0, 3);
  const score = await findSubject(pic);
  const grown = morph(attached(score, pw, H), pw, H, 12, true);
  const removed = subjectMask(pic, open[0], open[1], grown);
  const { clear, coloured } = judge(score, removed);
  const flat = flatPalette(pic, removed);
  const text = findText(original, pw, H);
  onProgress?.(1, 3);

  const plain = plainBackground(pic, clear ? grown : new Uint8Array(pw * H), open, flat !== null);
  if (plain) return drawPlain(placed, W, left, plain, pw, H, clear ? score : null);

  if (flat) {
    const keepOut = { w: pw, h: H, subject: clear ? grown : Uint8Array.from(score, (v) => (v > 0.5 ? 1 : 0)), text };
    const covered = clear && !coloured ? grown : null;
    const look = await readFlat(original, flat, covered, pw, H, null);
    // Only paper behind it all: nothing to paint.
    const paper = hasShapes(look, keepOut) ? null : printSides(look, placed, W, left, keepOut);
    if (paper) return paper;
    const art = await readFlat(original, flat, covered, pw, H, inpaint);
    onProgress?.(2, 3);
    return printSides(art, placed, W, left, keepOut) ?? compose(placed, flatPlate(art, placed), W, left, [placed.w, placed.w], null);
  }

  if (clear) for (let i = 0; i < removed.length; i++) removed[i] |= grown[i];
  else removed.fill(0); // all scenery: copy it as it is
  for (let i = 0; i < removed.length; i++) removed[i] |= text.area[i]; // never repeat lettering
  const bad = depth(removed, pw, H);
  const plate = await cleanScene(pic, placed, removed, bad, inpaint);
  onProgress?.(2, 3);
  const strips = [chooseStrip(bad, pw, H, -1, (left * H) / placed.h), chooseStrip(bad, pw, H, 1, (right * H) / placed.h)].map((n) => Math.round((n * placed.w) / pw)) as [number, number];
  return compose(placed, plate, W, left, strips, fadeWidths(score, removed, pw, H, open), { sure: grow(Uint8Array.from(removed, (v, p) => (text.area[p] || (v && score[p] > 0.25) ? 1 : 0)), pw, H, 3), bad, w: pw, h: H });
}

/** Sure parts of the subject, plus fainter ones attached to them (cloth, glow, shadow). */
function attached(score: Float32Array, w: number, h: number) {
  const found = Uint8Array.from(score, (v) => (v > 0.15 ? 1 : 0));
  const queue: number[] = [];
  for (let p = 0; p < found.length; p++) if (found[p]) queue.push(p);
  while (queue.length) {
    const p = queue.pop()!;
    const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
      if (q >= 0 && q < w * h && !found[q] && score[q] > 0.03) {
        found[q] = 1;
        queue.push(q);
      }
  }
  return found;
}

/** The scene without its subject, at the size of `placed`: painted roughly, then given real texture. */
async function cleanScene(pic: RGB, placed: Pixels, removed: Uint8Array, bad: Float32Array, inpaint: Inpaint): Promise<Pixels> {
  const { w, h } = pic;
  if (!removed.includes(1)) return placed;
  const paint: RGB = { w, h, data: pic.data.slice() };
  await fillBehind(paint, removed, bad, inpaint);
  let usable = Uint8Array.from(removed, (v) => 1 - v);
  if (usable.reduce((s, v) => s + v, 0) < w * h * 0.02) usable = usable.map((_, i) => (i % w < 8 || i % w >= w - 8 ? 1 : 0)); // nothing but subject: its outer rim
  const hole = usable.map((v) => 1 - v);
  const srcX = Int32Array.from(hole, (v, i) => (v ? -1 : i % w));
  const srcY = Int32Array.from(hole, (v, i) => (v ? -1 : Math.floor(i / w)));
  nearestPatches(paint, hole, pic, usable, srcX, srcY);
  // Broad colour from the paint, texture from the real spot, each measured in its
  // own place: where two spots meet, neither leaves an edge.
  const softPic = boxBlur(pic.data, w, h, 2, usable);
  const softPaint = boxBlur(paint.data, w, h, 2);
  const tint = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) if (hole[i]) for (let c = 0; c < 3; c++) tint[i * 3 + c] = (softPaint[i * 3 + c] - softPic[(srcY[i] * w + srcX[i]) * 3 + c]) * 255;

  const { w: W, h: H } = placed;
  const fx = W / w;
  const fy = H / h;
  const out = placed.data.slice();
  for (let Y = 0; Y < H; Y++) {
    const y = (Y + 0.5) / fy - 0.5;
    const y0 = Math.floor(y);
    for (let X = 0; X < W; X++) {
      const x = (X + 0.5) / fx - 0.5;
      const x0 = Math.floor(x);
      const s = [0, 0, 0];
      let touched = false;
      for (let n = 0; n < 4; n++) {
        const wx = Math.min(w - 1, Math.max(0, x0 + (n & 1)));
        const wy = Math.min(h - 1, Math.max(0, y0 + (n >> 1)));
        const k = (n & 1 ? x - x0 : 1 - x + x0) * (n >> 1 ? y - y0 : 1 - y + y0);
        const i = wy * w + wx;
        if (hole[i]) touched = true;
        // Whole-pixel shifts keep every copied pixel intact.
        const u = Math.min(W - 1, Math.max(0, X + Math.round((srcX[i] - wx) * fx)));
        const v = Math.min(H - 1, Math.max(0, Y + Math.round((srcY[i] - wy) * fy)));
        for (let c = 0; c < 3; c++) s[c] += k * (placed.data[(v * W + u) * 3 + c] + tint[i * 3 + c]);
      }
      if (touched) for (let c = 0; c < 3; c++) out[(Y * W + X) * 3 + c] = Math.min(255, Math.max(0, Math.round(s[c])));
    }
  }
  return { w: W, h: H, data: out };
}

/**
 * Per row and side: how far in (share of the width) the original fades into the
 * new background. Wide where the subject is cut off by the edge; where it only
 * comes close, just the bit of background beside it, never the subject itself.
 */
function fadeWidths(score: Float32Array, subject: Uint8Array, w: number, h: number, open: [boolean, boolean], ink = false): [Float32Array, Float32Array] {
  return [0, 1].map((side) => {
    const out = new Float32Array(h);
    if (!open[side]) return out;
    const at = (x: number, y: number) => y * w + (side ? w - 1 - x : x);
    const cut = new Float32Array(h);
    const room = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      let x = 0;
      while (x < w * FADE && score[at(x, y)] < 0.6) x++; // only sure parts are off limits
      cut[y] = Math.max(score[at(0, y)], score[at(1, y)]) >= 0.3 ? 1 : 0;
      room[y] = subject[at(1, y)] && !ink ? x : 0;
    }
    const long = longRuns(cut, ink ? 48 : 10) /* a label running off the edge just ends there */;
    for (let y = 0; y < h; y++) {
      let [s, near] = [0, Infinity];
      for (let j = -14; j <= 14; j++) {
        const q = Math.min(h - 1, Math.max(0, y + j));
        s += long[q] / 29;
        if (Math.abs(j) <= 6 && !long[q] && room[q]) near = Math.min(near, room[q]);
      }
      out[y] = Math.max(s * FADE, near < Infinity ? (near * 0.8) / w : 0);
    }
    return out;
  }) as [Float32Array, Float32Array];
}

/** Keep only runs of at least `n` set rows: a hem or a fingertip at the edge isn't a cut-off subject. */
function longRuns(v: Float32Array, n: number) {
  const out = v.slice();
  for (let y = 0; y < v.length; ) {
    let e = y;
    while (e < v.length && v[e]) e++;
    if (e - y < n) out.fill(0, y, e);
    y = e + 1;
  }
  return out;
}

const FADE = 0.16;

/** How much of the background to show over the original at X pixels from an edge. */
function veil(fades: [Float32Array, Float32Array], X: number, Y: number, w: number, h: number) {
  const y = Math.min(fades[0].length - 1, Math.floor((Y * fades[0].length) / h));
  let k = 0;
  for (const [f, t] of [[fades[0][y], (X + 0.5) / w], [fades[1][y], (w - X - 0.5) / w]]) {
    if (f <= 0 || t >= f) continue;
    const e = t / f;
    k = Math.max(k, 1 - e * e * (3 - 2 * e));
  }
  return k;
}

/** Original in the middle, repeats of the clean picture's edge strips on both sides. */
function compose(placed: Pixels, plate: Pixels, W: number, left: number, strips: [number, number], fades: [Float32Array, Float32Array] | null, scene?: { sure: Uint8Array; bad: Float32Array; w: number; h: number }): Pixels {
  const { w, h } = placed;
  const out = new Uint8Array(W * h * 3);
  for (let Y = 0; Y < h; Y++)
    for (let X = 0; X < W; X++) {
      const o = (Y * W + X) * 3;
      const x = X - left;
      if (x >= 0 && x < w) {
        const q = (Y * w + x) * 3;
        const k = fades ? veil(fades, x, Y, w, h) : 0;
        for (let c = 0; c < 3; c++) out[o + c] = k ? Math.round(placed.data[q + c] * (1 - k) + plate.data[q + c] * k) : placed.data[q + c];
        continue;
      }
      const t = x < 0 ? -1 - x : x - w;
      const n = Math.max(1, strips[x < 0 ? 0 : 1]);
      const m = Math.floor(t / n) % 2 ? n - 1 - (t % n) : t % n;
      const q = (Y * w + (x < 0 ? m : w - 1 - m)) * 3;
      out[o] = plate.data[q];
      out[o + 1] = plate.data[q + 1];
      out[o + 2] = plate.data[q + 2];
    }
  if (!scene) return { w: W, h, data: out };
  // Better than flipped copies, where the scene allows it: other slices of it that fit.
  const kept: Pixels = { w, h, data: placed.data.slice() };
  for (let Y = 0; Y < h; Y++) {
    const row = Math.min(scene.h - 1, Math.floor(((Y + 0.5) * scene.h) / h)) * scene.w;
    for (let X = 0; X < w; X++) if (scene.sure[row + Math.min(scene.w - 1, Math.floor(((X + 0.5) * scene.w) / w))]) for (let c = 0; c < 3; c++) kept.data[(Y * w + X) * 3 + c] = plate.data[(Y * w + X) * 3 + c];
  }
  for (const side of [0, 1]) {
    const gap = side ? W - left - w : left;
    if (gap <= 0) continue;
    const turn = <T extends Uint8Array | Float32Array>(v: T) => (side ? v : v.map((_, i) => v[Math.floor(i / scene.w) * scene.w + scene.w - 1 - (i % scene.w)])) as T;
    const more = continueScene(side ? kept : mirrored(kept), side ? plate : mirrored(plate), turn(scene.sure), turn(scene.bad), scene.w, scene.h, gap);
    if (!more) continue;
    for (let Y = 0; Y < h; Y++)
      for (let t = 0; t < more.w; t++) {
        const x = w - more.margin + t;
        const at = side ? x : w - 1 - x;
        const k = x >= w ? 1 : Math.max(more.cover[Y * more.w + t], fades ? veil(fades, at, Y, w, h) : 0);
        if (!k) continue;
        const o = (Y * W + left + at) * 3;
        for (let c = 0; c < 3; c++) out[o + c] = Math.round(more.data[(Y * more.w + t) * 3 + c] * k + (k < 1 ? placed.data[(Y * w + at) * 3 + c] * (1 - k) : 0));
      }
  }
  return { w: W, h, data: out };
}

/** Original in the middle, its own plain background everywhere else. */
function drawPlain(placed: Pixels, W: number, left: number, plain: Plain, pw: number, ph: number, score: Float32Array | null): Pixels {
  const { w, h } = placed;
  const fades = score ? fadeWidths(score, plain.subject, pw, ph, [left > 0, W - left - w > 0], plain.ink) : null;
  const out = new Uint8Array(W * h * 3);
  for (let Y = 0; Y < h; Y++) out.set(placed.data.subarray(Y * w * 3, (Y + 1) * w * 3), (Y * W + left) * 3);
  for (const side of [0, 1]) {
    const gap = side ? W - left - w : left;
    if (gap <= 0) continue;
    const cut = fades?.[side].some((f) => f > 0);
    const margin = Math.min(w, Math.round(cut ? w * FADE + 2 : h * 0.03));
    // Always drawn to the right; the left side is drawn mirrored.
    const seen = side ? placed : mirrored(placed);
    const flip = <T extends Uint8Array | Float32Array>(v: T, n: number) => (side ? v : v.map((_, i) => v[(Math.floor(i / n / pw) * pw + pw - 1 - (Math.floor(i / n) % pw)) * n + (i % n)]));
    const beside = drawBeside(seen, { subject: flip(plain.subject, 1) as Uint8Array, avoid: flip(plain.avoid, 1) as Uint8Array, base: flip(plain.base, 3) as Float32Array, spread: plain.spread }, pw, ph, margin, gap);
    for (let Y = 0; Y < h; Y++) {
      const f = fades?.[side][Math.min(ph - 1, Math.floor((Y * ph) / h))] ?? 0;
      for (let t = 0; t < beside.w; t++) {
        const x = w - margin + t;
        let k = x >= beside.takeover[Y] ? 1 : 0;
        if (!k && f > 0) {
          const e = (w - x - 0.5) / w / f;
          if (e < 1) k = 1 - e * e * (3 - 2 * e);
        }
        if (!k) continue;
        const o = (Y * W + (side ? left + x : left + w - 1 - x)) * 3;
        for (let c = 0; c < 3; c++) out[o + c] = Math.min(255, Math.max(0, Math.round(beside.data[(Y * beside.w + t) * 3 + c] * k + out[o + c] * (1 - k))));
      }
    }
  }
  return { w: W, h, data: out };
}

function mirrored(im: Pixels): Pixels {
  const data = new Uint8Array(im.data.length);
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) for (let c = 0; c < 3; c++) data[(y * im.w + x) * 3 + c] = im.data[(y * im.w + im.w - 1 - x) * 3 + c];
  return { w: im.w, h: im.h, data };
}

/**
 * How wide a strip of the edge to repeat (work px). Wide strips repeat less;
 * narrower ones stay clear of the subject, behind which the scene is guessed.
 */
function chooseStrip(bad: Float32Array, pw: number, H: number, side: 1 | -1, gap: number) {
  let guessed = 0;
  let best = { n: pw, cost: Infinity };
  for (let n = 1; n <= pw; n++) {
    const u = side === 1 ? pw - n : n - 1;
    for (let y = 0; y < H; y++) guessed += bad[y * pw + u] / H;
    const cost = (3 * guessed) / n + 0.16 * Math.max(1, gap / n);
    if (n >= pw * 0.18 && cost < best.cost) best = { n, cost };
  }
  return best.n;
}

/**
 * Is there a clear main subject (rather than scenery with a few vaguely
 * interesting spots), and do its colours alone already pick it out?
 */
function judge(score: Float32Array, byColour: Uint8Array) {
  let [sure, unsure, likely, hit] = [0, 0, 0, 0];
  for (let p = 0; p < byColour.length; p++) {
    const v = score[p];
    if (v > 0.7) sure++;
    else if (v > 0.1) unsure++;
    if (v > 0.5) {
      likely++;
      hit += byColour[p];
    }
  }
  // A big sure area always counts: copying a person is far worse than cutting into a pattern.
  const area = sure / byColour.length;
  return { clear: area > 0.12 || (area > 0.005 && sure > 0.42 * (sure + unsure)), coloured: hit >= likely * 0.5 };
}

/** Mask (1 = subject) of colours that don't occur along the open edges. */
function subjectMask(im: RGB, openL: boolean, openR: boolean, found: Uint8Array): Uint8Array {
  const { w, h } = im;
  const band = Math.max(4, Math.round(w * 0.035));
  const Q = 12;
  const hist = new Float32Array(Q * Q * Q);
  let n = 0;
  const bin = (v: number) => Math.min(Q - 1, Math.floor(v * Q));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // A subject cut off by the edge doesn't make its colours background.
      if (!((openL && x < band) || (openR && x >= w - band)) || found[y * w + x]) continue;
      const i = (y * w + x) * 3;
      hist[(bin(im.data[i]) * Q + bin(im.data[i + 1])) * Q + bin(im.data[i + 2])]++;
      n++;
    }
  const palette: number[][] = [];
  for (let r = 0; r < Q; r++)
    for (let g = 0; g < Q; g++)
      for (let b = 0; b < Q; b++) if (hist[(r * Q + g) * Q + b] > n * 0.008) palette.push([(r + 0.5) / Q, (g + 0.5) / Q, (b + 0.5) / Q]);
  if (n < h * 0.3) return new Uint8Array(w * h); // the subject fills the edges: no colours to go by
  const raw = new Uint8Array(w * h);
  const sure = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    let best = 9;
    for (const c of palette) {
      const d = Math.hypot(im.data[p * 3] - c[0], im.data[p * 3 + 1] - c[1], im.data[p * 3 + 2] - c[2]);
      if (d < best) best = d;
    }
    raw[p] = best > 0.17 ? 1 : 0;
    // Small text is as thin as a blended outline, but its colour isn't a mix of two edge colours.
    if (best > 0.35) {
      const v = [im.data[p * 3], im.data[p * 3 + 1], im.data[p * 3 + 2]];
      sure[p] = palette.some((c, i) => palette.some((d, j) => j > i && toSegment(v, c, d) < 0.15)) ? 0 : 1;
    }
  }
  // Drop thin blended outlines, then cover the subject's own outline.
  const core = morph(raw, w, h, 1, false);
  for (let p = 0; p < core.length; p++) core[p] |= sure[p];
  return morph(core, w, h, 3, true);
}

/** Distance from colour v to the line between colours a and b. */
function toSegment(v: number[], a: number[], b: number[]) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const t = Math.min(1, Math.max(0, ((v[0] - a[0]) * d[0] + (v[1] - a[1]) * d[1] + (v[2] - a[2]) * d[2]) / len));
  return dist(v, [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]);
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);


/** Square dilation (grow) or erosion. */
function morph(m: Uint8Array, w: number, h: number, r: number, grow: boolean) {
  const pass = (src: Uint8Array, dx: number, dy: number) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = grow ? 0 : 1;
        for (let i = -r; i <= r; i++) {
          const xx = Math.min(w - 1, Math.max(0, x + i * dx));
          const yy = Math.min(h - 1, Math.max(0, y + i * dy));
          const s = src[yy * w + xx];
          v = grow ? v | s : v & s;
        }
        out[y * w + x] = v;
      }
    return out;
  };
  return pass(pass(m, 1, 0), 0, 1);
}

/** Inpaint masked pixels of an image ≤512 high, window by window. */
async function heal(im: RGB, mask: Uint8Array, inpaint: Inpaint) {
  const N = LAMA_SIZE;
  const { w, h } = im;
  const hop = N - 160;
  for (let ox = w <= N ? Math.floor((w - N) / 2) : 0; ; ox += hop) {
    if (w > N) ox = Math.min(ox, w - N);
    const img = new Float32Array(3 * N * N);
    const m = new Float32Array(N * N);
    let any = false;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const sx = mirror(ox + x, w);
        const sy = mirror(y, h);
        const s = sy * w + sx;
        const d = y * N + x;
        if (mask[s]) {
          m[d] = 1;
          any = true;
        } else for (let c = 0; c < 3; c++) img[c * N * N + d] = im.data[s * 3 + c];
      }
    if (any) {
      const out = await inpaint(img, m);
      const last = w <= N || ox >= w - N;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < N; x++) {
          const cx = ox + x;
          // The right margin is redone with full context by the next window.
          if (cx < 0 || cx >= w || (!last && x >= N - 80)) continue;
          const s = y * w + cx;
          if (!mask[s]) continue;
          for (let c = 0; c < 3; c++) im.data[s * 3 + c] = Math.min(1, Math.max(0, out[c * N * N + y * N + x] / 255));
          mask[s] = 0;
        }
    }
    if (w <= N || ox >= w - N) break;
  }
}

/**
 * Paint what is behind the subject. In a big hole LaMa sees too little around
 * it and invents things, so the deep part is painted at half size, where the
 * hole is half as wide and the surroundings are in view.
 */
async function fillBehind(plate: RGB, removed: Uint8Array, deep: Float32Array, inpaint: Inpaint) {
  const { w, h } = plate;
  const hw = Math.max(8, Math.round(w / 2));
  const hh = h / 2;
  const small = resize(plate, hw, hh);
  const mask = new Uint8Array(hw * hh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (removed[y * w + x]) mask[(y >> 1) * hw + Math.min(hw - 1, Math.floor((x * hw) / w))] = 1;
  await Promise.all([heal(small, mask, inpaint), heal(plate, removed.slice(), inpaint)]);
  const big = resize(small, w, h);
  for (let p = 0; p < w * h; p++)
    if (removed[p]) for (let c = 0; c < 3; c++) plate.data[p * 3 + c] = plate.data[p * 3 + c] * (1 - deep[p]) + big.data[p * 3 + c] * deep[p];
}

function mirror(i: number, n: number) {
  const p = 2 * n;
  const m = ((i % p) + p) % p;
  return m < n ? m : p - 1 - m;
}

/**
 * Posters and vector art use a handful of flat colours. Returns those of the
 * background, or null when the picture is a photo or painting.
 */
function flatPalette(im: RGB, removed: Uint8Array): number[][] | null {
  const Q = 8;
  const n = new Float32Array(Q ** 3);
  const sum = new Float32Array(Q ** 3 * 3);
  let total = 0;
  for (let p = 0; p < im.w * im.h; p++) {
    if (removed[p]) continue;
    const [r, g, b] = [0, 1, 2].map((c) => Math.min(Q - 1, Math.floor(im.data[p * 3 + c] * Q)));
    const k = (r * Q + g) * Q + b;
    n[k]++;
    total++;
    for (let c = 0; c < 3; c++) sum[k * 3 + c] += im.data[p * 3 + c];
  }
  const colours: number[][] = [];
  for (const k of [...n.keys()].sort((x, y) => n[y] - n[x])) {
    if (n[k] < total * 0.03 || colours.length === 5) break;
    const col = [0, 1, 2].map((c) => sum[k * 3 + c] / n[k]);
    if (colours.every((o) => dist(o, col) > 0.25)) colours.push(col);
  }
  if (colours.length < 2) return null;
  // Exact mean of each colour (the first pass splits colours across bins).
  for (const o of colours) {
    const m = [0, 0, 0, 0];
    for (let p = 0; p < im.w * im.h; p++) {
      const v = [im.data[p * 3], im.data[p * 3 + 1], im.data[p * 3 + 2]];
      if (removed[p] || dist(o, v) > 0.15) continue;
      m[3]++;
      for (let c = 0; c < 3; c++) m[c] += v[c];
    }
    for (let c = 0; c < 3; c++) o[c] = m[c] / m[3];
  }
  let near = 0;
  for (let p = 0; p < im.w * im.h; p++) {
    if (removed[p]) continue;
    const v = [im.data[p * 3], im.data[p * 3 + 1], im.data[p * 3 + 2]];
    if (colours.some((o) => dist(o, v) < 0.05)) near++;
  }
  // Posters score ~0.85; photos and painted scenes stay below ~0.6.
  return near > total * 0.72 ? colours : null;
}

/** How deep inside the removed area each pixel is, 0..1 (1 = 20 px or more). */
function depth(m: Uint8Array, w: number, h: number) {
  const d = Float32Array.from(m, (v) => (v ? 1e3 : 0));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 1e3 : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = Math.min(d[y * w + x], at(x - 1, y) + 1, at(x, y - 1) + 1);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1);
  return d.map((v) => Math.min(1, v / 20));
}
