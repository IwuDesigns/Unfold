import { resize, type RGB } from "./image";
import { LAMA_SIZE, type Inpaint } from "./lama";
import type { Pixels } from "./pixels";
import { groups, grow } from "./plain";
import { boxBlur } from "./synth";
import type { Lettering } from "./text";

/**
 * Flat art (posters, prints): take the lettering out and finish the shapes it
 * covered. Done at fine detail with a tight mask, LaMa completes a half-hidden
 * rose well; where it is unsure it leaves murky smudges, which are recognised.
 * Without `inpaint` the covered parts are just paper: a quick first look.
 */
export type FlatArt = {
  w: number;
  h: number;
  /** Index into `colours` per pixel; 0 is the background. */
  kind: Uint8Array;
  colours: number[][];
  /** 1 where lettering was. */
  mask: Uint8Array;
  /** How murky the paint is around each pixel, 0..1. */
  unsure: Float32Array;
};

export async function readFlat(original: RGB, colours: number[][], extra: Uint8Array | null, ew: number, eh: number, inpaint: Inpaint | null): Promise<FlatArt> {
  const N = LAMA_SIZE;
  const w = Math.max(N, Math.min(800, original.w));
  const h = Math.max(N, Math.round((w * original.h) / original.w));
  const im = resize(original, w, h);
  const colour = (d: Float32Array, p: number) => [d[p * 3], d[p * 3 + 1], d[p * 3 + 2]];

  // Lettering: solid areas in a colour the background doesn't have. Printing dots are averaged out first.
  const even = boxBlur(im.data, w, h, 1);
  const odd = new Float32Array(w * h * 3);
  for (let p = 0; p < w * h; p++) odd[p * 3] = Math.min(...colours.map((o) => dist(o, colour(even, p)))) > 0.22 ? 1 : 0;
  const dense = boxBlur(odd, w, h, 3);
  const solid = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) solid[p] = dense[p * 3] > 0.75 ? 1 : 0;
  const mask = grow(solid, w, h, 6);
  if (extra) for (let p = 0; p < w * h; p++) mask[p] |= extra[Math.min(eh - 1, Math.floor((Math.floor(p / w) * eh) / h)) * ew + Math.min(ew - 1, Math.floor(((p % w) * ew) / w))];

  // Paint window by window, blending where windows overlap.
  const sum = new Float32Array(w * h * 3);
  const weight = new Float32Array(w * h);
  const starts = (len: number) => {
    if (!inpaint) return [];
    const n = Math.max(1, Math.ceil((len - N) / (N * 0.8)) + 1);
    return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : Math.round((i * (len - N)) / (n - 1))));
  };
  for (const oy of starts(h))
    for (const ox of starts(w)) {
      const img = new Float32Array(3 * N * N);
      const m = new Float32Array(N * N);
      let any = false;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const s = (oy + y) * w + ox + x;
          const d = y * N + x;
          if (mask[s]) {
            m[d] = 1;
            any = true;
          } else for (let c = 0; c < 3; c++) img[c * N * N + d] = im.data[s * 3 + c];
        }
      if (!any) continue;
      const out = await inpaint!(img, m);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const s = (oy + y) * w + ox + x;
          const k = Math.min(x + 1, N - x, 100) * Math.min(y + 1, N - y, 100);
          weight[s] += k;
          for (let c = 0; c < 3; c++) sum[s * 3 + c] += (k * out[c * N * N + y * N + x]) / 255;
        }
    }
  const art = im.data.slice();
  for (let p = 0; p < w * h; p++) if (mask[p]) for (let c = 0; c < 3; c++) art[p * 3 + c] = weight[p] ? sum[p * 3 + c] / weight[p] : colours[0][c];

  // Murky = painted, and not clearly one of the picture's flat colours.
  const smooth = boxBlur(art, w, h, 1);
  const kind = new Uint8Array(w * h);
  const doubt = new Float32Array(w * h * 3);
  for (let p = 0; p < w * h; p++) {
    const d = colours.map((o) => dist(o, colour(smooth, p)));
    const best = d.indexOf(Math.min(...d));
    kind[p] = best;
    if (mask[p]) doubt[p * 3] = Math.min(1, d[best] / 0.3);
  }
  const blurred = boxBlur(doubt, w, h, 5);
  return { w, h, kind, colours, mask, unsure: Float32Array.from(kind, (_, p) => blurred[p * 3]) };
}

/** The picture without its lettering, at the size of `placed`; uncovered parts are its own pixels. */
export function flatPlate(art: FlatArt, placed: Pixels): Pixels {
  const { w, h, mask, unsure } = art;
  const drop = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) if (mask[p] && art.kind[p] && unsure[p] > 0.35) drop[p] = 1;
  prune(art.kind, mask, drop, w, h);
  const kind = art.kind.map((v, p) => (drop[p] ? 0 : v));
  const own = mask.map((v, p) => (v || drop[p] ? 0 : 1));
  const paper = paperTile(placed, art);
  const out = placed.data.slice();
  const sx = w / placed.w;
  const sy = h / placed.h;
  for (let Y = 0; Y < placed.h; Y++)
    for (let X = 0; X < placed.w; X++) {
      const x = (X + 0.5) * sx - 0.5;
      const y = (Y + 0.5) * sy - 0.5;
      if (corners(x, y, w, h).every(([p]) => own[p])) continue;
      ink(out, (Y * placed.w + X) * 3, kind, art, paper, x, y, X, Y);
    }
  return { w: placed.w, h: placed.h, data: out };
}

const corners = (x: number, y: number, w: number, h: number) => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  return [0, 1, 2, 3].map((n) => {
    const u = Math.min(w - 1, Math.max(0, x0 + (n & 1)));
    const v = Math.min(h - 1, Math.max(0, y0 + (n >> 1)));
    return [v * w + u, (n & 1 ? x - x0 : 1 - x + x0) * (n >> 1 ? y - y0 : 1 - y + y0)];
  });
};

/** Write one output pixel of the art at (x, y): crisp flat colour plus the print's own texture. */
function ink(out: Uint8Array, o: number, kind: Uint8Array, art: FlatArt, paper: Paper, x: number, y: number, X: number, Y: number) {
  const g = ((Y % paper.h) * paper.w + (X % paper.w)) * 3;
  const share = new Float32Array(art.colours.length);
  for (const [p, k] of corners(x, y, art.w, art.h)) share[kind[p]] += k;
  let first = 0;
  let second = -1;
  for (let c = 1; c < share.length; c++) if (share[c] > share[first]) first = c;
  for (let c = 0; c < share.length; c++) if (c !== first && (second < 0 || share[c] > share[second])) second = c;
  const mix = second < 0 ? 0 : share[second] / (share[first] + share[second]);
  for (let c = 0; c < 3; c++) {
    const a = first ? art.colours[first][c] * 255 : paper.mean[c];
    const b = second > 0 ? art.colours[second][c] * 255 : paper.mean[c];
    out[o + c] = Math.max(0, Math.min(255, Math.round(a + (b - a) * mix + paper.data[g + c])));
  }
}

/** Is there anything on the paper besides the subject and the lettering? */
export function hasShapes(art: FlatArt, keepOut: KeepOut) {
  const barred = bar(art, keepOut);
  let n = 0;
  for (let p = 0; p < barred.length; p++) if (art.kind[p] && !art.mask[p] && !barred[p]) n++;
  return n > barred.length * 0.002;
}

/**
 * Sides for a print: its own paper, with its own complete shapes (whole roses,
 * not the half-hidden ones) laid out evenly on it. Shapes that run off the
 * picture's edge are carried on, mirrored. Null when the background isn't one
 * plain colour, or the art is something else than shapes on paper. Lettering and
 * pieces of the main subject are never repeated: then it's just the paper.
 */
export function printSides(art: FlatArt, placed: Pixels, W: number, left: number, keepOut: KeepOut): Pixels | null {
  const { w, h, kind, mask } = art;
  let ground = 0;
  let open = 0;
  let seen = 0;
  for (let p = 0; p < w * h; p++) {
    if (mask[p]) continue;
    seen++;
    if (!kind[p]) ground++;
  }
  const rim = Math.max(2, Math.round(w * 0.01));
  for (let y = 0; y < h; y++) for (let x = 0; x < rim; x++) open += (kind[y * w + x] ? 0 : 1) + (kind[y * w + w - 1 - x] ? 0 : 1);
  if (ground < seen * 0.5 || open < 2 * rim * h * 0.7) return null;

  const u = placed.w / w; // output pixels per art pixel
  const { h: H } = placed;
  const paper = paperTile(placed, art);
  const right = W - left - placed.w;
  const out = new Uint8Array(W * H * 3);
  const barred = bar(art, keepOut);
  const motifs = wholeShapes(art).filter((m) => {
    let [area, bad] = [0, 0];
    for (let p = 0; p < w * h; p++)
      if (m.kind[p]) {
        area++;
        bad += barred[p];
      }
    return bad < area * 0.25;
  });
  const run = [edgeShapes(art, true, barred), edgeShapes(art, false, barred)];

  // Even, staggered rows, turned and mirrored a little so it doesn't look stamped.
  type Spot = { m: Motif; x: number; y: number; cos: number; sin: number; flip: number };
  const spots: Spot[] = [];
  if (motifs.length) {
    const size = Math.max(...motifs.map((m) => m.r)) * u;
    const pitch = size * 3.1;
    const rows = Math.max(1, Math.round(H / (pitch * 0.8)));
    const rise = H / rows;
    for (const side of [0, 1]) {
      const gap = side ? right : left;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i * pitch < gap + pitch; i++) {
          const n = i * 3 + j * 5 + side;
          const m = motifs[(i + j + side) % motifs.length];
          const t = size * 1.25 + (i + (j % 2) / 2) * pitch + Math.sin(n * 2.4) * size * 0.2; // distance from the picture
          const y = (j + 0.5) * rise + Math.cos(n * 1.7) * size * 0.2;
          if (t - size > gap) continue;
          // Leave room for the shapes that carry on from the picture.
          const near = Math.ceil((m.r + 10) * 1.05);
          const ax = t / u;
          const ay = y / u;
          let clash = false;
          for (let b = -near; b <= near && !clash; b += 3)
            for (let a = -near; a <= near; a += 3) {
              const xx = Math.round(ax + a);
              const yy = Math.round(ay + b);
              if (a * a + b * b > near * near || xx < 0 || xx >= w || yy < 0 || yy >= h) continue;
              if (run[side][yy * w + (side ? w - 1 - xx : xx)]) {
                clash = true;
                break;
              }
            }
          if (clash) continue;
          const turn = Math.sin(n * 1.3 + 0.6) * 0.32;
          spots.push({ m, x: side ? left + placed.w + t : left - t, y, cos: Math.cos(turn), sin: Math.sin(turn), flip: n % 2 ? -1 : 1 });
        }
    }
  }
  for (let Y = 0; Y < H; Y++)
    for (let X = 0; X < W; X++) {
      const o = (Y * W + X) * 3;
      const x = X - left;
      if (x >= 0 && x < placed.w) {
        for (let c = 0; c < 3; c++) out[o + c] = placed.data[(Y * placed.w + x) * 3 + c];
        continue;
      }
      const side = x < 0 ? 0 : 1;
      const t = side ? x - placed.w : -1 - x;
      const ay = (Y + 0.5) / u - 0.5;
      if (t < placed.w) ink(out, o, run[side], art, paper, side ? w - 1 - t / u : t / u, ay, X, Y);
      else ink(out, o, NONE(w * h), art, paper, 0, 0, X, Y);
    }
  for (const s of spots) {
    const r = Math.ceil(s.m.r * u * 1.1);
    for (let Y = Math.max(0, Math.floor(s.y - r)); Y < Math.min(H, s.y + r); Y++)
      for (let X = Math.max(0, Math.floor(s.x - r)); X < Math.min(W, s.x + r); X++) {
        if (X >= left && X < left + placed.w) continue;
        const dx = (X - s.x) / u;
        const dy = (Y - s.y) / u;
        const x = s.m.cx + s.flip * (dx * s.cos + dy * s.sin);
        const y = s.m.cy - dx * s.sin + dy * s.cos;
        if (x < 0 || y < 0 || x > w - 1 || y > h - 1) continue;
        if (corners(x, y, w, h).some(([p]) => s.m.kind[p])) ink(out, (Y * W + X) * 3, s.m.kind, art, paper, x, y, X, Y);
      }
  }
  return { w: W, h: H, data: out };
}

/** What must not be repeated: where the subject and the lettering are (w × h). */
export type KeepOut = { w: number; h: number; subject: Uint8Array; text: Lettering };

/** The parts of the art that are subject or lettering, and everything else in a colour used for lettering. */
function bar(art: FlatArt, { w, h, subject, text }: KeepOut): Uint8Array {
  const at = (p: number) => Math.min(h - 1, Math.floor((Math.floor(p / art.w) * h) / art.h)) * w + Math.min(w - 1, Math.floor(((p % art.w) * w) / art.w));
  const used = new Float32Array(art.colours.length);
  let letters = 0;
  for (let p = 0; p < art.w * art.h; p++)
    if (text.strokes[at(p)]) {
      letters++;
      if (!art.mask[p]) used[art.kind[p]]++; // masked: a colour the art doesn't have
    }
  return Uint8Array.from(art.kind, (k, p) => (k && (subject[at(p)] || text.area[at(p)] || used[k] > letters * 0.4) ? 1 : 0));
}

let none = new Uint8Array(0);
const NONE = (n: number) => (none.length === n ? none : (none = new Uint8Array(n)));

type Motif = { kind: Uint8Array; cx: number; cy: number; r: number };

/** Distance (px, roughly round) from each pixel to the nearest one that is set. */
function distance(m: Uint8Array, w: number, h: number) {
  const d = Float32Array.from(m, (v) => (v ? 0 : 1e4));
  const see = (p: number, x: number, y: number, k: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h) d[p] = Math.min(d[p], d[y * w + x] + k);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      see(p, x - 1, y, 1);
      see(p, x, y - 1, 1);
      see(p, x - 1, y - 1, 1.4);
      see(p, x + 1, y - 1, 1.4);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const p = y * w + x;
      see(p, x + 1, y, 1);
      see(p, x, y + 1, 1);
      see(p, x + 1, y + 1, 1.4);
      see(p, x - 1, y + 1, 1.4);
    }
  return d;
}

/** Complete, compact shapes (a rose head without its branch), best first. */
function wholeShapes(art: FlatArt): Motif[] {
  const { w, h, kind, mask, unsure } = art;
  const k = w / 800;
  const shape = kind.map((v) => (v ? 1 : 0));
  const flip = (d: Float32Array, r: number, far: boolean) => Uint8Array.from(d, (v) => (far ? v > r : v <= r) ? 1 : 0);
  // Fill the thin lines inside a shape, then drop everything thin (stems, twigs).
  const filled = flip(distance(flip(distance(shape, w, h), 6 * k, true), w, h), 6 * k, true);
  const thick = flip(distance(filled.map((v) => 1 - v), w, h), 19 * k, true);
  // Thick parts that meet once grown back are one shape (a rose and its base).
  const cores = groups(flip(distance(thick, w, h), 20 * k, false), w, h).map((g) => g.filter((p) => thick[p]));
  const found: (Motif & { area: number })[] = [];
  for (const core of cores) {
    const seed = new Uint8Array(w * h);
    for (const p of core) seed[p] = 1;
    const d = distance(seed, w, h);
    const zone: number[] = [];
    for (let p = 0; p < w * h; p++) if (d[p] <= 34 * k) zone.push(p);
    const own = new Uint8Array(w * h);
    let [x0, x1, y0, y1, area, guessed, murk] = [w, 0, h, 0, 0, 0, 0];
    const inside = new Uint8Array(w * h);
    for (const p of zone) inside[p] = shape[p];
    for (const g of groups(inside, w, h)) {
      // Crumbs, and pieces that only poke in from a neighbour, don't belong.
      if (g.length < 25 * k * k || !g.some((p) => d[p] < 20 * k)) continue;
      for (const p of g) {
        own[p] = kind[p];
        const x = p % w;
        const y = Math.floor(p / w);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        area++;
        guessed += mask[p];
        murk += unsure[p];
      }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const whole = x0 > 2 && y0 > 2 && x1 < w - 3 && y1 < h - 3;
    if (!whole || area < 1500 * k * k || guessed > area * 0.5 || murk > area * 0.25 || Math.max(bw / bh, bh / bw) > 2) continue;
    found.push({ kind: own, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.hypot(bw, bh) / 2, area });
  }
  found.sort((a, b) => b.area - a.area);
  // Two finds this close together are one flower, e.g. a rose and its base.
  for (let i = 0; i < found.length; i++)
    for (let j = found.length - 1; j > i; j--) {
      const [m, n] = [found[i], found[j]];
      if (Math.hypot(m.cx - n.cx, m.cy - n.cy) > 0.65 * (m.r + n.r)) continue;
      let [x0, x1, y0, y1, area] = [w, 0, h, 0, 0];
      for (let p = 0; p < w * h; p++) {
        m.kind[p] ||= n.kind[p];
        if (!m.kind[p]) continue;
        area++;
        x0 = Math.min(x0, p % w);
        x1 = Math.max(x1, p % w);
        y0 = Math.min(y0, Math.floor(p / w));
        y1 = Math.max(y1, Math.floor(p / w));
      }
      found[i] = { kind: m.kind, area, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 };
      found.splice(j, 1);
    }
  return found.filter((m) => m.area > found[0].area * 0.35).slice(0, 4);
}

/** Shapes that touch the left or right edge, to be carried on past it. */
function edgeShapes(art: FlatArt, atLeft: boolean, barred: Uint8Array) {
  const { w, h, kind, mask, unsure } = art;
  const sure = kind.map((v, p) => (v && !barred[p] && !(mask[p] && unsure[p] > 0.5) ? 1 : 0));
  const out = new Uint8Array(w * h);
  for (const g of groups(grow(sure, w, h, 3), w, h)) {
    if (!g.some((p) => (atLeft ? p % w < 2 : p % w > w - 3) && sure[p])) continue;
    for (const p of g) if (sure[p] && (atLeft ? p % w : w - 1 - (p % w)) < w * 0.3) out[p] = kind[p];
  }
  return out;
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Drop shapes that are tiny or mostly guessed; what stays is a flower, a leaf or a branch. */
function prune(kind: Uint8Array, mask: Uint8Array, drop: Uint8Array, w: number, h: number) {
  const shape = kind.map((v, p) => (v && !drop[p] ? 1 : 0));
  const joined = grow(shape, w, h, 2);
  const done = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!joined[s] || done[s]) continue;
    const part = [s];
    done[s] = 1;
    for (let i = 0; i < part.length; i++) {
      const p = part[i];
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < w * h && joined[q] && !done[q]) {
          done[q] = 1;
          part.push(q);
        }
    }
    const own = part.filter((p) => shape[p]);
    const guessed = own.filter((p) => mask[p]).length;
    const cut = own.some((p) => mask[p]) || part.some((p) => mask[p]);
    if (cut && (own.length < w * h * 0.0011 || guessed > own.length * 0.72)) for (const p of part) if (kind[p]) drop[p] = 1;
  }
}

type Paper = { w: number; h: number; data: Float32Array; mean: number[] };

/** The print's own texture (dots, paper), from the largest visible square of plain background, folded so it repeats without a seam. */
function paperTile(placed: Pixels, art: FlatArt): Paper {
  const { w, h, kind, mask } = art;
  const free = new Int32Array(w * h);
  let best = { n: 0, x: 0, y: 0 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p] || kind[p]) continue;
      free[p] = 1 + (x && y ? Math.min(free[p - 1], free[p - w], free[p - w - 1]) : 0);
      if (free[p] > best.n) best = { n: free[p], x, y };
    }
  const n = Math.max(1, Math.floor(((best.n - 4) * placed.w) / w));
  const x0 = Math.max(0, Math.round(((best.x - best.n + 3) * placed.w) / w));
  const y0 = Math.max(0, Math.round(((best.y - best.n + 3) * placed.h) / h));
  const at = (x: number, y: number, c: number) => placed.data[(Math.min(placed.h - 1, y0 + y) * placed.w + Math.min(placed.w - 1, x0 + x)) * 3 + c];
  const mean = [0, 0, 0];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) mean[c] += at(x, y, c) / (n * n);
  const size = 2 * n;
  const data = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) data[(y * size + x) * 3 + c] = at(x < n ? x : size - 1 - x, y < n ? y : size - 1 - y, c) - mean[c];
  return { w: size, h: size, data, mean };
}
