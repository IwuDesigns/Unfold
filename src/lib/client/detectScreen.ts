import { DEVICES } from "../shared/devices";
import { RESOLUTION_PRESETS, validateResolution } from "../shared/resolutions";

export type DetectedScreen = { width: number; height: number; match?: string };

/**
 * Best guess at this computer's native screen resolution: CSS screen size ×
 * device pixel ratio. Browser zoom skews the ratio slightly, so results within
 * 4 % of a known resolution snap to it. Returns null on phones/tablets or
 * anything that isn't a plausible landscape desktop screen.
 */
export function detectScreen(): DetectedScreen | null {
  if (typeof window === "undefined" || !window.screen) return null;
  const dpr = window.devicePixelRatio || 1;
  let w = Math.round(window.screen.width * dpr);
  let h = Math.round(window.screen.height * dpr);
  if (h > w) [w, h] = [h, w]; // rotated
  const touchOnly =
    window.matchMedia?.("(pointer: coarse)").matches && !window.matchMedia?.("(any-pointer: fine)").matches;
  if (touchOnly) return null; // phone or tablet: not the screen the wallpaper is for
  if (Math.max(window.screen.width, window.screen.height) < 1000) return null;

  const known = [
    ...DEVICES.map((d) => ({ w: d.width, h: d.height, name: d.name })),
    ...RESOLUTION_PRESETS.map((p) => ({ w: p.width, h: p.height, name: p.label })),
  ];
  let best: { w: number; h: number; name: string; err: number } | null = null;
  for (const k of known) {
    const err = Math.max(Math.abs(k.w - w) / k.w, Math.abs(k.h - h) / k.h);
    if (err < 0.04 && (!best || err < best.err)) best = { ...k, err };
  }
  if (best) return { width: best.w, height: best.h, match: best.name };

  w = Math.round(w / 2) * 2;
  h = Math.round(h / 2) * 2;
  return validateResolution(w, h) ? null : { width: w, height: h };
}
