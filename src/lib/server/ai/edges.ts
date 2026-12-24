import sharp from "sharp";
import type { PlacementLayout } from "../../shared/geometry";

/**
 * Many saved photos have a darker or lighter outermost pixel line. Next to a
 * painted side it shows as a thin line, so where an open edge has one, the
 * outer 2 px are replaced by the pixels just inside them.
 */
export async function cleanEdgeLines(source: Buffer, open: PlacementLayout["open"]): Promise<Buffer> {
  const { data, info } = await sharp(source).removeAlpha().toColorspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  if (w < 16 || h < 16) return source;
  let changed = false;
  const fix = (len: number, at: (i: number, depth: number) => number) => {
    let diff = 0;
    let base = 0;
    for (let i = 0; i < len; i++)
      for (let ch = 0; ch < 3; ch++) {
        diff += data[at(i, 0) + ch] - data[at(i, 2) + ch];
        base += data[at(i, 2) + ch] - data[at(i, 4) + ch];
      }
    // A line: the outer pixels shift the same way all along, unlike further in.
    if (Math.abs(diff - base) / (len * 3) < 4) return;
    for (let i = 0; i < len; i++)
      for (let ch = 0; ch < 3; ch++) data[at(i, 0) + ch] = data[at(i, 1) + ch] = data[at(i, 2) + ch];
    changed = true;
  };
  if (open.left) fix(h, (i, d) => (i * w + d) * 3);
  if (open.right) fix(h, (i, d) => (i * w + w - 1 - d) * 3);
  if (open.top) fix(w, (i, d) => (d * w + i) * 3);
  if (open.bottom) fix(w, (i, d) => ((h - 1 - d) * w + i) * 3);
  if (!changed) return source;
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
}
