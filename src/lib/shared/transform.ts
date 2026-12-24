/**
 * Orientation applied to the wallpaper before conversion.
 * Order: rotate (clockwise) first, then mirror. Client preview and server
 * both follow this order, so they always match.
 */
export type Orientation = { rotate: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean };

export const IDENTITY: Orientation = { rotate: 0, flipH: false, flipV: false };

export function isIdentity(o: Orientation) {
  return o.rotate === 0 && !o.flipH && !o.flipV;
}

const norm = (deg: number) => ((((deg % 360) + 360) % 360) as Orientation["rotate"]);

/** Rotate what the user currently sees by `deg` (±90), keeping flips visually stable. */
export function rotateView(o: Orientation, deg: 90 | -90): Orientation {
  // Mirroring reverses rotation direction: F∘R(a) then R(d) on screen = F∘R(a−d) for one flip.
  const oneFlip = o.flipH !== o.flipV;
  return { ...o, rotate: norm(o.rotate + (oneFlip ? -deg : deg)) };
}

export function orientedSize(w: number, h: number, o: Orientation) {
  return o.rotate === 90 || o.rotate === 270 ? { width: h, height: w } : { width: w, height: h };
}

export function parseOrientation(v: unknown): Orientation | null {
  if (v == null) return IDENTITY;
  if (typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const r = Number(o.rotate ?? 0);
  if (![0, 90, 180, 270].includes(r)) return null;
  return { rotate: r as Orientation["rotate"], flipH: o.flipH === true, flipV: o.flipV === true };
}
