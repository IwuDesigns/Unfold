import { resize, type RGB } from "./image";
import { groups, grow } from "./plain";
import { boxBlur } from "./synth";

/** `area`: the words, with room around them. `strokes`: just the letters of sure words (4 or more). */
export type Lettering = { area: Uint8Array; strokes: Uint8Array };

/**
 * Where the picture has lettering (1), at w × h. Letters are never repeated in
 * the sides. Found by what makes text text: several separate, evenly coloured
 * shapes of about the same height, side by side on one line.
 */
export function findText(original: RGB, w: number, h: number): Lettering {
  const W = Math.max(256, Math.min(900, original.w));
  const H = Math.max(1, Math.round((W * original.h) / original.w));
  const im = resize(original, W, H);
  const found = new Uint8Array(W * H);
  const drawn = new Uint8Array(W * H);
  // Small and large lettering stand out from their surroundings at different scales.
  for (const reach of [10, 34]) {
    const around = boxBlur(im.data, W, H, reach);
    for (const sign of [1, -1]) {
      const stands = new Uint8Array(W * H);
      for (let p = 0; p < W * H; p++) {
        const d = im.data[p * 3] + im.data[p * 3 + 1] + im.data[p * 3 + 2] - around[p * 3] - around[p * 3 + 1] - around[p * 3 + 2];
        stands[p] = d * sign > 0.42 ? 1 : 0;
      }
      type Letter = { g: number[]; x0: number; x1: number; y0: number; y1: number; c: number[] };
      const letters: Letter[] = [];
      for (const g of groups(stands, W, H)) {
        if (g.length < 12 || g.length > W * H * 0.02) continue;
        const l: Letter = { g, x0: W, x1: 0, y0: H, y1: 0, c: [0, 0, 0] };
        for (const p of g) {
          l.x0 = Math.min(l.x0, p % W);
          l.x1 = Math.max(l.x1, p % W);
          l.y0 = Math.min(l.y0, Math.floor(p / W));
          l.y1 = Math.max(l.y1, Math.floor(p / W));
          for (let c = 0; c < 3; c++) l.c[c] += im.data[p * 3 + c] / g.length;
        }
        const [bw, bh] = [l.x1 - l.x0 + 1, l.y1 - l.y0 + 1];
        if (bh < 6 || bh > W * 0.3 || bw > bh * 2 || g.length < bw * bh * 0.15) continue;
        letters.push(l);
      }
      letters.sort((a, b) => a.x0 - b.x0);
      // Chain neighbours on the same line.
      const next = letters.map((a, i) => {
        const ah = a.y1 - a.y0 + 1;
        for (let j = i + 1; j < letters.length; j++) {
          const b = letters[j];
          const bh = b.y1 - b.y0 + 1;
          const gap = b.x0 - a.x1;
          if (gap > Math.max(ah, bh)) break;
          const level = Math.min(Math.abs(a.y1 - b.y1), Math.abs(a.y0 - b.y0)) <= 0.12 * Math.max(ah, bh) + 1;
          const shared = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
          if (gap > -2 && gap < 0.6 * Math.max(ah, bh) && Math.max(ah / bh, bh / ah) < 1.8 && level && shared > 0.5 * Math.min(ah, bh) && Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]) < 0.16) return j;
        }
        return -1;
      });
      const led = new Uint8Array(letters.length);
      for (const j of next) if (j >= 0) led[j] = 1;
      letters.forEach((_, i) => {
        if (led[i]) return;
        const word: Letter[] = [];
        for (let j = i; j >= 0; j = next[j]) word.push(letters[j]);
        if (word.length < 3) return;
        // The same shape over and over is a pattern (hearts, stars), not a word.
        const same = (v: number[]) => Math.max(...v) < Math.min(...v) * 1.15;
        if (same(word.map((l) => l.g.length)) && same(word.map((l) => l.x1 - l.x0 + 1)) && same(word.map((l) => l.y1 - l.y0 + 1))) return;
        if (word.length > 3) for (const l of word) for (const p of l.g) drawn[p] = 1;
        // The whole box, so accents, dots and thin strokes are covered too.
        const [y0, y1] = [Math.min(...word.map((l) => l.y0)), Math.max(...word.map((l) => l.y1))];
        const pad = Math.ceil((y1 - y0) * 0.18) + 1;
        for (let y = Math.max(0, y0 - pad); y <= Math.min(H - 1, y1 + pad); y++) found.fill(1, y * W + Math.max(0, word[0].x0 - pad), y * W + Math.min(W, word[word.length - 1].x1 + pad + 1));
      });
    }
  }
  const fit = (m: Uint8Array) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) out[Math.min(h - 1, Math.floor((y * h) / H)) * w + Math.min(w - 1, Math.floor((x * w) / W))] = 1;
    return out;
  };
  return { area: grow(fit(found), w, h, 1), strokes: fit(drawn) };
}
