import sharp from "sharp";
import type { PlacementLayout } from "../../shared/geometry";
import { extendSides } from "./recreate";
import { blank, type RGB } from "./image";
import { esrganSession, findSubject, lamaSession, runEsrgan, runLama } from "./runtime";
import { ESRGAN_SCALE, ESRGAN_TILE, tileCount, upscale4x } from "./upscale";

export type AiProgress = (stage: "downloading" | "generating" | "upscaling", message: string, fraction?: number) => void;

/** Decode to the RGB float image the AI code works with (optionally downsized). */
export async function toRGB(data: Buffer, maxPx?: number): Promise<RGB> {
  let img = sharp(data).removeAlpha().toColorspace("srgb");
  const meta = await sharp(data).metadata();
  if (maxPx && meta.width! * meta.height! > maxPx) {
    const k = Math.sqrt(maxPx / (meta.width! * meta.height!));
    img = img.resize(Math.round(meta.width! * k), Math.round(meta.height! * k), { kernel: sharp.kernel.lanczos3 });
  }
  const { data: raw, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const out = blank(info.width, info.height);
  for (let i = 0; i < raw.length; i++) out.data[i] = raw[i] / 255;
  return out;
}

/**
 * AI Fill: extend the picture to the target size with its own background
 * (see recreate.ts). Returns the finished picture as PNG, original included.
 */
export async function paintBackground(
  source: Buffer,
  targetW: number,
  targetH: number,
  layout: PlacementLayout,
  onProgress: AiProgress,
) {
  // Loaded on first use: plain backgrounds never need it, and it is by far the biggest model.
  const lama = () => lamaSession((got, total) =>
    onProgress("downloading", `Setting up the free AI model on the server — ${Math.round(got / 1e6)} of ${Math.round(total / 1e6)} MB (first time only)`, got / total),
  );
  const steps = ["Finding the main subject", "Working out the background", "Drawing the new sides at full size"];
  const full = await toRGB(source, 8_000_000);
  const data = await sharp(source).removeAlpha().toColorspace("srgb").resize(layout.width, layout.height, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
  // A real copy: Buffer.slice() shares memory, and the clean background is drawn on a slice of this.
  const placed = { w: layout.width, h: layout.height, data: new Uint8Array(data) };
  const out = await extendSides(full, placed, targetW, targetH, layout, async (img, mask) => runLama(await lama(), img, mask), findSubject, (done, total) => {
    onProgress(done === total - 1 ? "upscaling" : "generating", steps[Math.min(done, steps.length - 1)], done / total);
  });
  return sharp(out.data, { raw: { width: targetW, height: targetH, channels: 3 } }).png({ compressionLevel: 6, adaptiveFiltering: true }).toBuffer();
}

/** Largest original (pixels) AI upscale takes; bigger ones use Sharpen. */
export const AI_UPSCALE_MAX_PX = 3_000_000;

/**
 * AI upscale: Real-ESRGAN 4× tile by tile, resampling each tile straight to
 * the final size so the 4× image never has to exist in memory.
 */
export async function aiUpscale(source: Buffer, scale: number, onProgress: AiProgress) {
  const esr = await esrganSession();
  const src = await toRGB(source);
  const W = Math.round(src.w * scale);
  const H = Math.round(src.h * scale);
  const out = Buffer.alloc(W * H * 3);
  const r = scale / ESRGAN_SCALE; // 4×-space → final
  const TS = ESRGAN_TILE * ESRGAN_SCALE;
  const total = tileCount(src.w, src.h);
  await upscale4x(
    src,
    (t) => runEsrgan(esr, t),
    (done) => onProgress("upscaling", `AI is rebuilding detail — ${Math.round((done / Math.max(1, total)) * 100)}%`, total ? done / total : 1),
    undefined,
    (tile, ox, oy, bx, by, bw, bh) => {
      // Each final pixel belongs to the tile containing its centre; its
      // samples may reach into the tile's overlap margin, which is real data.
      const X0 = Math.max(0, Math.ceil(bx * r - 0.5));
      const Y0 = Math.max(0, Math.ceil(by * r - 0.5));
      const X1 = Math.min(W, Math.ceil((bx + bw) * r - 0.5));
      const Y1 = Math.min(H, Math.ceil((by + bh) * r - 0.5));
      const n = Math.max(1, Math.ceil(1 / r)); // supersamples per axis
      for (let Y = Y0; Y < Y1; Y++)
        for (let X = X0; X < X1; X++) {
          let rr = 0;
          let gg = 0;
          let bb = 0;
          for (let sy = 0; sy < n; sy++)
            for (let sx = 0; sx < n; sx++) {
              const u = Math.min(TS - 1, Math.max(0, Math.floor((X + (sx + 0.5) / n) / r) - ox));
              const v = Math.min(TS - 1, Math.max(0, Math.floor((Y + (sy + 0.5) / n) / r) - oy));
              const i = (v * TS + u) * 3;
              rr += tile[i];
              gg += tile[i + 1];
              bb += tile[i + 2];
            }
          const c = n * n;
          const o = (Y * W + X) * 3;
          out[o] = Math.round((rr / c) * 255);
          out[o + 1] = Math.round((gg / c) * 255);
          out[o + 2] = Math.round((bb / c) * 255);
        }
    },
  );
  const data = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 6, adaptiveFiltering: true }).toBuffer();
  return { data, width: W, height: H };
}
