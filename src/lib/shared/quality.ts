import { layoutPlacement } from "./geometry";
import type { ConversionMethod, Placement } from "./types";

/** How to improve detail when the original has to be enlarged. */
export type Enhance = "off" | "sharpen" | "ai";

/** Below this enlargement there is nothing worth enhancing. */
export const ENHANCE_MIN = 1.05;

/**
 * How much the original's own pixels are enlarged in the final wallpaper.
 * ≤ 1 means the output has at least as many pixels as the original provides:
 * full detail. Above 1, the image is being stretched beyond its resolution.
 */
export function enlargementFor(
  method: ConversionMethod,
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  placement: Placement,
) {
  if (method === "smart") {
    // Smart Scale keeps one axis and widens the other (see smartScale.ts).
    const needWider = targetW / targetH >= srcW / srcH;
    return needWider ? targetH / srcH : targetW / srcW;
  }
  return layoutPlacement(srcW, srcH, targetW, targetH, placement).height / srcH;
}

export type Grade = "crisp" | "sharp" | "good" | "soft" | "low";

export const GRADE_INFO: Record<Grade, { label: string; tone: "ok" | "warn" | "bad"; text: string }> = {
  crisp: { label: "Crisp", tone: "ok", text: "Full detail — your image has more pixels than the screen needs." },
  sharp: { label: "Sharp", tone: "ok", text: "Enlarged only slightly; looks sharp on screen." },
  good: { label: "Good", tone: "warn", text: "Noticeably enlarged; fine detail is a little soft up close." },
  soft: { label: "Soft", tone: "warn", text: "Enlarged a lot; looks soft on a high-resolution screen." },
  low: { label: "Low detail", tone: "bad", text: "Your image is much smaller than the screen; expect visible blur." },
};

/** Grade from how much the original is enlarged (independent of enhancement). */
export function gradeFor(enlarge: number): Grade {
  if (enlarge <= ENHANCE_MIN) return "crisp";
  if (enlarge <= 1.35) return "sharp";
  if (enlarge <= 1.8) return "good";
  if (enlarge <= 2.5) return "soft";
  return "low";
}

export const ENHANCE_INFO: Record<Enhance, { label: string; text: string }> = {
  off: { label: "Off", text: "Plain high-quality (Lanczos) resize." },
  sharpen: {
    label: "Sharpen",
    text: "High-quality resize plus edge-aware sharpening tuned to the enlargement. Instant, on this server. Makes edges crisper; it can't invent detail that isn't there.",
  },
  ai: {
    label: "AI upscale",
    text: "Free AI (Real-ESRGAN) rebuilds fine detail and edges before scaling, for the sharpest result. Adds a few seconds.",
  },
};

export function parseEnhance(v: unknown): Enhance | null {
  if (v === undefined || v === null) return "off";
  return v === "off" || v === "sharpen" || v === "ai" ? v : null;
}

/**
 * AI upscale takes minutes on one small processor, more than hosts like Vercel
 * allow per request. next.config.ts turns it off there; Sharpen stays.
 */
export const AI_UPSCALE_ON = process.env.NEXT_PUBLIC_AI_UPSCALE !== "off";
