/**
 * Exercises the Sharp processing layer directly (no server):
 *   npm run test:processing
 *
 * For several portrait sources × every preset and some custom resolutions it
 * checks that Ambient Extend and the AI-extension pre/post pipeline produce the
 * exact target size, keep the WHOLE original (nothing cropped), and leave the
 * original's pixels untouched.
 *
 * The AI step itself is replaced here by a local stand-in (a blurred copy of
 * the working canvas) because this test must run without network or API keys.
 * It checks the plumbing around the model, not the model's output.
 */
import sharp from "sharp";
import { LAMA_SIZE } from "../src/lib/server/ai/lama";
import { extendSides } from "../src/lib/server/ai/recreate";
import { fromRGBA, toRGBA, blank, resize as resizeRGB, type RGB } from "../src/lib/server/ai/image";
import { cleanEdgeLines } from "../src/lib/server/ai/edges";
import { upscale4x, ESRGAN_TILE } from "../src/lib/server/ai/upscale";
import { layoutPlacement } from "../src/lib/shared/geometry";

/** Stand-in for LaMa: fills masked pixels with the mean of the known ones. */
async function fakeInpaint(img: Float32Array, mask: Float32Array) {
  const N = LAMA_SIZE * LAMA_SIZE;
  const out = new Float32Array(3 * N);
  for (let c = 0; c < 3; c++) {
    let sum = 0, n = 0;
    for (let i = 0; i < N; i++) if (!mask[i]) { sum += img[c * N + i]; n++; }
    const mean = n ? sum / n : 0.5;
    for (let i = 0; i < N; i++) out[c * N + i] = (mask[i] ? mean : img[c * N + i]) * 255;
  }
  return out;
}

/** Stand-in for the subject finder: nothing found. */
const noSubject = async (im: RGB) => new Float32Array(im.w * im.h);

/** The finished picture (as RGB floats), from a plainly resized original. */
async function rebuild(im: RGB, tw: number, th: number, L: ReturnType<typeof layoutPlacement>, find = noSubject) {
  const at = resizeRGB(im, L.width, L.height);
  const placed = { w: at.w, h: at.h, data: Uint8Array.from(at.data, (v) => Math.round(v * 255)) };
  const before = placed.data.slice();
  const out = await extendSides(im, placed, tw, th, L, fakeInpaint, find);
  check(Buffer.compare(Buffer.from(before.buffer), Buffer.from(placed.data.buffer)) === 0, "the original was overwritten in memory");
  const drawn = blank(out.w, out.h);
  for (let i = 0; i < out.data.length; i++) drawn.data[i] = out.data[i] / 255;
  return drawn;
}

/** Stand-in for Real-ESRGAN: nearest-neighbour 4×. */
async function fakeSuperRes(tile: Float32Array) {
  const T = ESRGAN_TILE, S = 4 * T;
  const out = new Float32Array(3 * S * S);
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) out[c * S * S + y * S + x] = tile[c * T * T + (y >> 2) * T + (x >> 2)];
  return out;
}
import { ambientExtend } from "../src/lib/server/ambientExtend";
import { applyOrientation } from "../src/lib/server/orient";
import { smartScale } from "../src/lib/server/smartScale";
import { SMART_SCALE_MAX, shapeStretch } from "../src/lib/shared/geometry";
import { IDENTITY, rotateView, type Orientation } from "../src/lib/shared/transform";
import { RESOLUTION_PRESETS } from "../src/lib/shared/resolutions";
import { makeWallpaper } from "./fixtures";

const SOURCES: { w: number; h: number; fmt: "png" | "jpeg" | "webp"; subjectY: number }[] = [
  { w: 1080, h: 2340, fmt: "png", subjectY: 0.3 }, // Android 19.5:9
  { w: 1170, h: 2532, fmt: "jpeg", subjectY: 0.7 }, // iPhone 13/14
  { w: 1290, h: 2796, fmt: "webp", subjectY: 0.5 }, // iPhone Pro Max
  { w: 720, h: 1600, fmt: "jpeg", subjectY: 0.25 }, // 20:9 low-res
  { w: 1440, h: 3200, fmt: "png", subjectY: 0.6 }, // QHD+ Android
  { w: 1600, h: 1200, fmt: "png", subjectY: 0.5 }, // 4:3 photo
  { w: 1200, h: 1200, fmt: "jpeg", subjectY: 0.45 }, // square photo
  { w: 3440, h: 1440, fmt: "png", subjectY: 0.5 }, // panorama (needs taller)
];
const TARGETS = [
  ...RESOLUTION_PRESETS.map((p) => ({ w: p.width, h: p.height, label: p.label })),
  { w: 2560, h: 1080, label: "Custom 21:9" },
  { w: 1366, h: 768, label: "Custom laptop" },
  { w: 5120, h: 1440, label: "Custom 32:9" },
];

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures++;
    console.log(`    ✗ ${msg}`);
  }
}

async function normalize(buf: Buffer) {
  const { data, info } = await sharp(buf).rotate().toColorspace("srgb").png().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

let smartChecked = 0;

async function otherChecks() {
  // A placement that isn't full-height/centred (Ambient only; AI Fill uses full size).
  {
    const src = await normalize(await makeWallpaper(1170, 2532, "png"));
    const amb = await ambientExtend(src.data, src.width, src.height, 3840, 2160, { scale: 0.7, x: 0.15, y: 0.8 });
    check(amb.width === 3840 && amb.height === 2160, "scaled ambient placement output size");
  }

  // Tiled 4× upscaler: with a nearest-neighbour stand-in, tiling must be exact (no seams).
  {
    console.log("\nAI tiling");
    const { data, info } = await sharp(await makeWallpaper(333, 250, "png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const im = fromRGBA(data, info.width, info.height);
    const up = await upscale4x(im, fakeSuperRes);
    let bad = 0;
    for (let y = 0; y < up.h; y++)
      for (let x = 0; x < up.w; x++)
        for (let c = 0; c < 3; c++)
          if (Math.abs(up.data[(y * up.w + x) * 3 + c] - im.data[((y >> 2) * im.w + (x >> 2)) * 3 + c]) > 1e-6) bad++;
    check(up.w === 1332 && up.h === 1000 && bad === 0, `tiled upscale exact (${bad} wrong values)`);
    // Vertical fill (panorama on a taller screen) and the narrow-canvas case.
    for (const [w, h, tw, th] of [[3440, 1440, 2560, 1600], [3000, 1000, 1920, 1200]]) {
      const L = layoutPlacement(w, h, tw, th, { scale: 1, x: 0.5, y: 0.5 });
      const bg = await rebuild(fromRGBA(new Uint8Array(w * h * 4).fill(128), w, h), tw, th, L);
      check(Math.abs(bg.w / bg.h - tw / th) / (tw / th) < 0.015 && L.open.top, `vertical fill ${w}×${h} → ${tw}×${th}: ${bg.w}×${bg.h}`);
    }
    console.log("  ✓ tiling and fill geometry checked");
  }

  // Flip / rotate: red top-left quadrant on blue, check where red ends up.
  {
    console.log("\nFlip & rotate");
    const W = 400, H = 800;
    const img = await sharp({ create: { width: W, height: H, channels: 3, background: "#0000ff" } })
      .composite([{ input: { create: { width: W / 2, height: H / 2, channels: 3, background: "#ff0000" } }, left: 0, top: 0 }])
      .png()
      .toBuffer();
    const cases: [string, Orientation, "tl" | "tr" | "bl" | "br", number, number][] = [
      ["none", IDENTITY, "tl", W, H],
      ["flip horizontal", { rotate: 0, flipH: true, flipV: false }, "tr", W, H],
      ["flip vertical", { rotate: 0, flipH: false, flipV: true }, "bl", W, H],
      ["rotate right", { rotate: 90, flipH: false, flipV: false }, "tr", H, W],
      ["rotate left", { rotate: 270, flipH: false, flipV: false }, "bl", H, W],
      ["180", { rotate: 180, flipH: false, flipV: false }, "br", W, H],
      // UI sequence: flip horizontally, then rotate right → red should go TL→TR→BR
      ["flip H then rotate right (UI)", rotateView({ ...IDENTITY, flipH: true }, 90), "br", H, W],
      ["rotate right then flip H (UI)", { ...rotateView(IDENTITY, 90), flipH: true }, "tl", H, W],
    ];
    for (const [name, o, where, ew, eh] of cases) {
      const r = await applyOrientation(img, o);
      const raw = await sharp(r.data).removeAlpha().raw().toBuffer();
      const px = (x: number, y: number) => raw[(y * r.width + x) * 3];
      const corners = { tl: px(5, 5), tr: px(r.width - 5, 5), bl: px(5, r.height - 5), br: px(r.width - 5, r.height - 5) };
      const redAt = (Object.entries(corners).find(([, v]) => v > 200) ?? ["none"])[0];
      check(r.width === ew && r.height === eh && redAt === where, `${name}: red at ${redAt} (want ${where}), ${r.width}×${r.height}`);
    }
    console.log(`  ✓ ${cases.length} orientation cases checked`);
  }

  // --- a lone subject on a plain background: only background at the sides, no line where the picture ends ---
  {
    const [W, H] = [300, 600];
    for (const [name, base] of [["dark", 0.04], ["light", 0.88]] as const) {
      const im = blank(W, H);
      // Wings up to both edges, cut off on the right.
      const isIt = (x: number, y: number) => (Math.abs(x - 150) < 40 && y > 200 && y < 520) || (y > 260 && y < 330 && x > 14);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const v = isIt(x, y) ? 0.5 + 0.1 * Math.sin(x) : base + (y / H) * 0.05 + ((x * 7 + y * 13) % 5) * 0.004;
          im.data.set([v, v, v], (y * W + x) * 3);
        }
      const find = async (p: RGB) => Float32Array.from({ length: p.w * p.h }, (_, i) => (isIt(((i % p.w) / p.w) * W, (Math.floor(i / p.w) / p.h) * H) ? 1 : 0));
      const L = layoutPlacement(W, H, 1920, 1080, { scale: 1, x: 0.5, y: 0.5 });
      const c = await rebuild(im, 1920, 1080, L, find);
      let stray = 0, line = 0;
      for (let y = 0; y < c.h; y++) {
        for (let x = 0; x < c.w; x++) if ((x < L.left || x >= L.left + L.width) && Math.abs(c.data[(y * c.w + x) * 3] - base - (y / c.h) * 0.05) > 0.05) stray++;
        for (const e of [L.left, L.left + L.width]) line = Math.max(line, Math.abs(c.data[(y * c.w + e) * 3] - c.data[(y * c.w + e - 1) * 3]));
      }
      check(stray === 0, `${name}: ${stray} side pixels are not plain background`);
      check(line < 0.06, `${name}: visible line where the picture ends (step ${line.toFixed(2)})`);
    }
    console.log("  ✓ lone subject: plain sides, no line at the picture's edge");
  }

  // --- the background keeps its own look: as many stars, as bright; dots on the same grid; rough stays rough ---
  {
    const [W, H] = [540, 1080];
    let seed = 9;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const stars = Array.from({ length: 420 }, () => [Math.floor(rand() * W), Math.floor(rand() * H)]);
    const noise = Float32Array.from({ length: W * H }, () => rand() - 0.5);
    const kinds: [string, (x: number, y: number) => number][] = [
      ["stars", () => 0.02],
      ["dots", (x, y) => (Math.hypot(((x + (Math.floor(y / 30) % 2) * 15) % 30) - 15, (y % 30) - 15) < 6 ? 0.55 : 0.8)],
      ["rough", (x, y) => 0.4 + noise[y * W + x] * 0.12],
      ["smooth", (_, y) => 0.5 + (y / H) * 0.1],
    ];
    const isIt = (x: number, y: number) => Math.abs(x - 270) < 90 && y > 400 && y < 900;
    const find = async (p: RGB) => Float32Array.from({ length: p.w * p.h }, (_, i) => (isIt(((i % p.w) / p.w) * W, (Math.floor(i / p.w) / p.h) * H) ? 1 : 0));
    for (const [name, value] of kinds) {
      const im = blank(W, H);
      const put = (x: number, y: number, v: number) => im.data.set([v, v, v], (y * W + x) * 3);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, value(x, y));
      if (name === "stars") for (const [x, y] of stars) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (x + a < W && y + b < H) put(x + a, y + b, 0.8);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isIt(x, y)) im.data.set([0.8, 0.1, 0.1], (y * W + x) * 3);
      const L = layoutPlacement(W, H, 1920, 1080, { scale: 1, x: 0.5, y: 0.5 });
      const c = await rebuild(im, 1920, 1080, L, find);
      // Fine texture (difference to the pixel two over) and brightest spots, above the subject vs. in the sides.
      const measure = (x0: number, x1: number, y1: number) => {
        let [rough, bright, n] = [0, 0, 0];
        for (let y = 0; y < y1; y++)
          for (let x = x0; x < x1 - 2; x++) {
            const v = c.data[(y * c.w + x) * 3];
            rough += Math.abs(v - c.data[(y * c.w + x + 2) * 3]);
            if (v > 0.6) bright++;
            n++;
          }
        return [rough / n, bright / n];
      };
      const real = measure(L.left, L.left + L.width, 380);
      for (const [x0, x1] of [[0, L.left], [L.left + L.width, 1920]]) {
        const drawn = measure(x0, x1, 1080);
        const near = (a: number, b: number, slack: number) => Math.abs(a - b) <= slack * b + 0.002;
        check(near(drawn[0], real[0], name === "stars" ? 0.4 : 0.15), `${name}: sides ${drawn[0].toFixed(4)} rough, picture ${real[0].toFixed(4)}`);
        check(near(drawn[1], real[1], name === "stars" ? 0.4 : 0.1), `${name}: ${(drawn[1] * 100).toFixed(2)}% bright, picture ${(real[1] * 100).toFixed(2)}%`);
      }
    }
    // Soft fades are background, not shapes: dark top and bottom, a vignette, a strong gradient.
    const fades: [string, (x: number, y: number) => number][] = [
      ["dark top and bottom", (_, y) => 0.92 * Math.min(1, Math.min(y, H - y) / (H * 0.2))],
      ["vignette", (x, y) => 0.92 - 0.55 * Math.min(1, Math.max(0, Math.hypot((x - W / 2) / W, (y - H / 2) / H) - 0.4) / 0.3)],
      ["top-to-bottom gradient", (_, y) => 0.05 + (0.85 * y) / H],
    ];
    for (const [name, light] of fades) {
      const im = blank(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) im.data.set(isIt(x, y) ? [0.8, 0.1, 0.1] : Array(3).fill(light(x, y)), (y * W + x) * 3);
      const L = layoutPlacement(W, H, 1920, 1080, { scale: 1, x: 0.5, y: 0.5 });
      const c = await rebuild(im, 1920, 1080, L, find);
      let [off, jump] = [0, 0];
      const at = (x: number, y: number) => c.data[(y * c.w + x) * 3];
      const edge = Math.round(L.left);
      for (let y = 4; y < 1076; y++) {
        const want = light(0, ((y + 0.5) * H) / 1080);
        off = Math.max(off, Math.abs(at(20, y) - want));
        for (let x = 21; x < edge + 20; x++) jump = Math.max(jump, Math.abs(at(x, y) - at(x - 1, y)));
      }
      check(off < (name === "vignette" ? 0.3 : 0.06), `${name}: side doesn't follow the fade (off by ${off.toFixed(2)})`);
      check(jump < 0.03, `${name}: hard shape or line in the side (${jump.toFixed(3)})`);
    }
    // No left-right-left-right: neither lines drawn on rough paper nor a landscape may come back mirrored.
    {
      const hill = (x: number) => 620 + 60 * Math.sin(x / 41) + 45 * Math.sin(x / 97 + 1);
      const sheet = (x: number, y: number) => 0.86 + noise[y * W + x] * 0.1 + noise[(y >> 3) * W + (x >> 3)] * 0.05;
      const scenes: [string, (x: number, y: number) => number][] = [
        ["drawn on paper", (x, y) => (y % 140 < 3 && (x < 130 || x > 410) ? 0.15 : sheet(x, y))],
        ["landscape", (x, y) => (y > hill(x) ? 0.25 : 0.75) + noise[(y >> 2) * W + (x >> 2)] * 0.12],
      ];
      for (const [name, value] of scenes) {
        const im = blank(W, H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) im.data.set(isIt(x, y) ? [0.8, 0.1, 0.1] : Array(3).fill(value(x, y)), (y * W + x) * 3);
        const L = layoutPlacement(W, H, 1920, 1080, { scale: 1, x: 0.5, y: 0.5 });
        const c = await rebuild(im, 1920, 1080, L, find);
        const at = (x: number, y: number) => c.data[(y * c.w + x) * 3];
        // Around every upright line in the sides: how alike are left and right of it?
        let worst = 1;
        for (let m = 80; m < L.left; m++) {
          let [same, usual] = [0, 0];
          for (let y = 5; y < 1080; y += 11)
            for (let d = 3; d < 70; d += 3) {
              same += (at(m - d, y) - at(m + d - 1, y)) ** 2;
              usual += (at(m - d, y) - at(m + d + 8, y)) ** 2;
            }
          worst = Math.min(worst, same / usual);
        }
        check(worst > 0.5, `${name}: the side is mirrored (${worst.toFixed(2)})`);
        if (name !== "landscape") {
          let ink = 0;
          for (let y = 0; y < 1080; y++) for (let x = 0; x < L.left - 40; x++) if (at(x, y) < 0.4) ink++;
          check(ink < 60, `${name}: lines copied into the side (${ink} px)`);
        }
      }
    }
    // Dots that shrink to nothing in the bottom-left corner must come back further out, not leave a blank side.
    {
      const im = blank(W, H);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const size = 7 * Math.min(1, Math.max(0, (x + (H - y) * 0.6 - 150) / 400));
          const v = Math.hypot(((x + (Math.floor(y / 30) % 2) * 15) % 30) - 15, (y % 30) - 15) < size ? 0.68 : 0.88;
          im.data.set(isIt(x, y) ? [0.8, 0.1, 0.1] : [v, v, v], (y * W + x) * 3);
        }
      const L = layoutPlacement(W, H, 1920, 1080, { scale: 1, x: 0.5, y: 0.5 });
      const c = await rebuild(im, 1920, 1080, L, find);
      let dark = 0;
      for (let y = 800; y < 1080; y++) for (let x = 0; x < 250; x++) if (c.data[(y * c.w + x) * 3] < 0.78) dark++;
      check(dark > 280 * 250 * 0.05, `fading dots: bottom-left side left blank (${((dark / 70000) * 100).toFixed(1)}% dots)`);
    }
    console.log("  ✓ backgrounds keep their stars, dots, roughness and smoothness");
  }

  // --- the subject is never repeated; background objects are ---------------
  {
    const open = { left: true, right: true, top: false, bottom: false };
    const W = 300, H = 600;
    // Blue background, yellow "flowers" reaching both edges, a red figure in the middle.
    const im = blank(W, H);
    const isRed = (x: number, y: number) => x > 110 && x < 190 && y > 150 && y < 500;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const flower = (x % 75) - 37, fy = (y % 90) - 45;
        const c = isRed(x, y) ? [0.9, 0.1, 0.1] : flower ** 2 + fy ** 2 < 500 || (fy ** 2 < 36 && (x < 20 || x > 280)) ? [0.95, 0.85, 0.1] : [0.1, 0.3, 0.9];
        im.data.set(c, (y * W + x) * 3);
      }
    const find = async (p: RGB) => {
      const m = new Float32Array(p.w * p.h);
      for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (isRed((x / p.w) * W, (y / p.h) * H)) m[y * p.w + x] = 1;
      return m;
    };
    const L = layoutPlacement(W, H, 1920, 1080, { scale: 1, x: 0.5, y: 0.5 });
    const c = await rebuild(im, 1920, 1080, L, find);
    const k = c.w / 1920;
    // Sharpness: the strongest steps between neighbours must be as steep as in the original.
    const steepest = (x0: number, x1: number) => {
      const s: number[] = [];
      for (let y = 0; y < c.h; y += 3) for (let x = x0; x < x1 - 1; x++) s.push(Math.abs(c.data[(y * c.w + x) * 3 + 2] - c.data[(y * c.w + x + 1) * 3 + 2]));
      return s.sort((p, q) => q - p)[Math.floor(s.length * 0.005)];
    };
    const inside = steepest(L.left + 4, L.left + Math.floor(L.width * 0.3));
    const sides = steepest(4, L.left - 4);
    check(sides > inside * 0.8, `sides are blurrier than the original (${sides.toFixed(2)} vs ${inside.toFixed(2)})`);
    let red = 0, yellow = 0, n = 0;
    for (let y = 0; y < c.h; y++)
      for (let x = 0; x < c.w; x++) {
        if (x >= L.left * k - 1 && x <= (L.left + L.width) * k + 1) continue;
        const [r, g, b] = c.data.subarray((y * c.w + x) * 3, (y * c.w + x) * 3 + 3);
        n++;
        if (r > 0.6 && g < 0.3) red++;
        if (r > 0.7 && g > 0.6 && b < 0.4) yellow++;
      }
    check(red === 0, `subject was copied into the sides (${red} px)`);
    check(yellow > n * 0.05, `background objects missing from the sides (${((yellow / n) * 100).toFixed(1)}%)`);

    // A dark outermost pixel line is removed; a clean photo is returned as is.
    const raw = Buffer.alloc(64 * 64 * 3, 180);
    const clean = await sharp(raw, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
    for (let y = 0; y < 64; y++) raw.fill(150, (y * 64 + 63) * 3, (y * 64 + 64) * 3);
    const lined = await sharp(raw, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
    check((await cleanEdgeLines(clean, open)) === clean, "clean photo should be untouched");
    const fixed = await sharp(await cleanEdgeLines(lined, open)).raw().toBuffer();
    check(fixed[63 * 3] === 180, `edge line not removed (${fixed[63 * 3]})`);
    console.log("  ✓ subject never repeated, background objects recreated, edge lines removed");
  }

  // Lettering and torn-paper pieces of a character on plain black: the sides are plain black.
  {
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const blob = (x: number, y: number, r: number) => `<polygon fill="#fff" points="${Array.from({ length: 14 }, (_, i) => { const a = (i * Math.PI) / 7, q = r * (0.6 + rnd() * 0.4); return `${x + q * Math.cos(a)},${y + q * Math.sin(a)}`; }).join(" ")}"/>`;
    const words = ["HEAVEN", "EARTH", "ALONE", "HONORED"].map((t, i) => `<text x="250" y="${120 + i * 70}" font-family="Helvetica" font-weight="bold" font-size="52" text-anchor="middle" fill="#fff">${t}</text>`).join("");
    const pieces = [[150, 480, 60], [270, 500, 50], [180, 610, 60], [310, 640, 55], [170, 740, 55], [300, 770, 60]].map(([x, y, r]) => blob(x, y, r)).join("");
    const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="450" height="900"><rect width="100%" height="100%"/>${words}${pieces}</svg>`)).png().toBuffer();
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const L = layoutPlacement(450, 900, 1600, 900, { scale: 1, x: 0.5, y: 0.5 });
    const seen = async (im: RGB) => Float32Array.from({ length: im.w * im.h }, (_, p) => (Math.floor(p / im.w) > im.h * 0.45 && im.data[p * 3] > 0.5 ? 0.9 : 0));
    for (const [name, find] of [["seen", seen], ["not seen", noSubject]] as const) {
      const bg = await rebuild(fromRGBA(data, info.width, info.height), 1600, 900, L, find);
      let lit = 0;
      for (let y = 0; y < bg.h; y++) for (let x = 0; x < bg.w; x++) if ((x < L.left - 2 || x > L.left + L.width + 2) && bg.data[(y * bg.w + x) * 3] > 0.1) lit++;
      if (name === "seen") check(lit === 0, `lettering or character pieces repeated in the sides (${lit} px)`);
      else check(lit === 0, `lettering's colour repeated in the sides, subject not found (${lit} px)`);
    }
    console.log("  ✓ lettering and pieces of the character stay out of the sides");
  }
}

async function main() {
  const t0 = Date.now();
  // PART=1/3 … 3/3 checks a share of the pictures, PART=rest the other checks; without it, everything runs.
  const [part, parts] = (process.env.PART ?? "").split("/").map(Number);
  const sources = process.env.PART === "rest" ? [] : SOURCES.filter((_, i) => !parts || i % parts === part - 1);
  for (const s of sources) {
    const raw = await makeWallpaper(s.w, s.h, s.fmt, s.subjectY);
    const src = await normalize(raw);
    console.log(`\nSource ${s.w}×${s.h} ${s.fmt} (subject at ${Math.round(s.subjectY * 100)}%)`);

    for (const t of TARGETS) {
      // --- Ambient Extend (whole image, no crop) ---
      const amb = await ambientExtend(src.data, src.width, src.height, t.w, t.h, { scale: 1, x: 0.5, y: 0.5 });
      const am = await sharp(amb.data).metadata();
      check(am.width === t.w && am.height === t.h, `${t.label}: ambient output ${am.width}×${am.height}`);
      const AL = amb.layout;
      check(AL.left >= 0 && AL.top >= 0 && AL.left + AL.width <= t.w && AL.top + AL.height <= t.h, `${t.label}: original not fully inside canvas`);
      check(Math.abs(AL.width / AL.height - src.width / src.height) < 0.01, `${t.label}: original aspect changed (stretched)`);
      {
        const ref = await sharp(src.data).removeAlpha().resize(AL.width, AL.height, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
        const out = await sharp(amb.data).removeAlpha().raw().toBuffer();
        let maxD = 0;
        // Open edges are intentionally blended into the fill; sample outside that band.
        const fe = Math.min(240, Math.max(24, Math.round(t.w * 0.09))) + 2;
        const inX = (v: number) => Math.min(AL.width - 1 - (AL.open.right ? fe : 0), Math.max(AL.open.left ? fe : 0, v));
        const inY = (v: number) => Math.min(AL.height - 1 - (AL.open.bottom ? fe : 0), Math.max(AL.open.top ? fe : 0, v));
        for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.05], [0.5, 0.95], [0.3, 0.3], [0.7, 0.8]]) {
          const x = inX(Math.floor(AL.width * fx)), y = inY(Math.floor(AL.height * fy));
          const ri = (y * AL.width + x) * 3, oi = ((AL.top + y) * t.w + AL.left + x) * 3;
          maxD = Math.max(maxD, Math.abs(ref[ri] - out[oi]) + Math.abs(ref[ri + 1] - out[oi + 1]) + Math.abs(ref[ri + 2] - out[oi + 2]));
        }
        check(maxD <= 3, `${t.label}: ambient altered original pixels (Δ=${maxD})`);
      }

      // --- Smart Scale (only where the shape change is allowed) ---
      if (shapeStretch(src.width, src.height, t.w, t.h) <= SMART_SCALE_MAX) {
        const sm = await smartScale(src.data, src.width, src.height, t.w, t.h);
        const smm = await sharp(sm.data).metadata();
        check(smm.width === t.w && smm.height === t.h, `${t.label}: smart output ${smm.width}×${smm.height}`);
        // Nothing cropped: the four corners of the source survive in the output corners.
        const a = await sharp(src.data).removeAlpha().resize(64, 64, { fit: "fill" }).raw().toBuffer();
        const b = await sharp(sm.data).removeAlpha().resize(64, 64, { fit: "fill" }).raw().toBuffer();
        let worst = 0;
        for (const [x, y] of [[1, 1], [62, 1], [1, 62], [62, 62]]) {
          const i = (y * 64 + x) * 3;
          worst = Math.max(worst, Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]));
        }
        check(worst < 40, `${t.label}: smart corners differ (Δ=${worst}) — content may be cropped`);
        smartChecked++;
      }

      // --- AI Fill plumbing (recreated sides → composite) ---
      if (t.w * t.h <= 9_000_000) {
        const placement = { scale: 1, x: 0.5, y: 0.5 };
        const L = layoutPlacement(src.width, src.height, t.w, t.h, placement);
        const { data: rgba, info } = await sharp(src.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const bg = await rebuild(fromRGBA(rgba, info.width, info.height), t.w, t.h, L);
        check(bg.w === t.w && bg.h === t.h, `${t.label}: fill size ${bg.w}×${bg.h}`);
        check(Math.abs(bg.w / bg.h - t.w / t.h) / (t.w / t.h) < 0.015, `${t.label}: fill aspect drift`);
        const bgPng = await sharp(Buffer.from(toRGBA(bg)), { raw: { width: bg.w, height: bg.h, channels: 4 } }).png().toBuffer();
        const final = { data: bgPng, width: bg.w, height: bg.h };
        check(final.width === t.w && final.height === t.h, `${t.label}: AI Fill output ${final.width}×${final.height}`);
        const ref = await sharp(src.data).removeAlpha().resize(L.width, L.height, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
        const out = await sharp(final.data).removeAlpha().raw().toBuffer();
        const cx = Math.floor(L.width / 2);
        const cy = Math.floor(L.height / 2);
        const ri = (cy * L.width + cx) * 3;
        const oi = ((L.top + cy) * t.w + (L.left + cx)) * 3;
        const diff = Math.abs(ref[ri] - out[oi]) + Math.abs(ref[ri + 1] - out[oi + 1]) + Math.abs(ref[ri + 2] - out[oi + 2]);
        check(diff <= 3, `${t.label}: original pixels altered in AI Fill composite (Δ=${diff})`);
      }
    }
    console.log(`  ✓ ${TARGETS.length} resolutions checked (Smart Scale applicable to ${smartChecked} so far)`);
  }

  if (!parts) await otherChecks();
  console.log(`\n${failures === 0 ? "All checks passed" : `${failures} check(s) FAILED`} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
