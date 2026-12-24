import type { Placement } from "./types";

export const DEFAULT_PLACEMENT: Placement = { scale: 1, x: 0.5, y: 0.5 };

export type PlacementLayout = {
  /** Size of the original once placed on the target canvas. */
  width: number;
  height: number;
  left: number;
  top: number;
  /** Which edges of the original touch generated content (need blending). */
  open: { left: boolean; right: boolean; top: boolean; bottom: boolean };
};

/** Where the (unstretched) original lands on a targetW × targetH canvas. */
export function layoutPlacement(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  placement: Placement,
): PlacementLayout {
  const scale = Math.min(Math.max(placement.scale, 0.4), 1);
  const fit = Math.min(targetH / srcH, targetW / srcW) * scale;
  const width = Math.max(1, Math.round(srcW * fit));
  const height = Math.max(1, Math.round(srcH * fit));
  const px = Math.min(Math.max(placement.x, 0), 1);
  const py = Math.min(Math.max(placement.y, 0), 1);
  const left = Math.round((targetW - width) * px);
  const top = Math.round((targetH - height) * py);
  return {
    width,
    height,
    left,
    top,
    open: {
      left: left > 0,
      right: left + width < targetW,
      top: top > 0,
      bottom: top + height < targetH,
    },
  };
}

/**
 * Smart Scale can make an image at most this much wider (or taller) than its
 * own shape before stretched areas start to look obviously drawn out.
 */
export const SMART_SCALE_MAX = 1.8;

/** How much the image's shape must change to match the screen (≥ 1). */
export function shapeStretch(srcW: number, srcH: number, targetW: number, targetH: number) {
  const r = targetW / targetH / (srcW / srcH);
  return r >= 1 ? r : 1 / r;
}
