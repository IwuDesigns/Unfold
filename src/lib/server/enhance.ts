import sharp from "sharp";
import type { Enhance } from "../shared/quality";
import { AI_UPSCALE_ON, ENHANCE_MIN } from "../shared/quality";
import { AI_UPSCALE_MAX_PX, type AiProgress } from "./ai/aiFill";
import { runOffThread } from "./ai/pool";

export type EnhanceResult = {
  data: Buffer;
  width: number;
  height: number;
  /** What was actually applied (may differ from the request; see note). */
  applied: Enhance;
  note?: string;
};

/**
 * "Sharpen" (Sharp) or "AI upscale" (free Real-ESRGAN on this server).
 * Pre-scale the original to the size it will be shown at, so every method
 * below works at (about) 1:1 and the final image gets the enhanced detail.
 * Nothing happens if the original doesn't need enlarging.
 */
export async function enhanceSource(
  data: Buffer,
  w: number,
  h: number,
  enlarge: number,
  mode: Enhance,
  onProgress: AiProgress = () => {},
): Promise<EnhanceResult> {
  if (mode === "off" || enlarge <= ENHANCE_MIN) return { data, width: w, height: h, applied: "off" };
  const tw = Math.round(w * enlarge);
  const th = Math.round(h * enlarge);

  if (mode === "ai" && AI_UPSCALE_ON) {
    if (w * h > AI_UPSCALE_MAX_PX) {
      const r = await sharpen(data, tw, th, enlarge);
      return { ...r, applied: "sharpen", note: "Your image is too large for AI upscaling, so Sharpen was used instead." };
    }
    const up = await runOffThread(data, { task: "upscale", scale: enlarge }, onProgress);
    // Snap to the exact size the layout expects (rounding can differ by 1 px).
    if (up.width === tw && up.height === th) return { ...up, applied: "ai" };
    const fixed = await sharp(up.data).resize(tw, th, { fit: "fill" }).png({ compressionLevel: 1 }).toBuffer();
    return { data: fixed, width: tw, height: th, applied: "ai" };
  }

  const r = await sharpen(data, tw, th, enlarge);
  return { ...r, applied: "sharpen" };
}

/**
 * Lanczos upscale + unsharp mask scaled to the enlargement. Flat areas get
 * almost no sharpening (m1), so noise and JPEG blocks aren't amplified;
 * edges get more (m2).
 */
async function sharpen(data: Buffer, tw: number, th: number, enlarge: number) {
  const k = Math.min(1.5, enlarge - 1);
  const out = await sharp(data)
    .removeAlpha()
    .resize(tw, th, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.7 + 0.6 * k, m1: 0.25, m2: 1.4 + 1.2 * k, x1: 2.5, y2: 12, y3: 22 })
    .png({ compressionLevel: 1 })
    .toBuffer();
  return { data: out, width: tw, height: th };
}
