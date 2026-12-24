import sharp from "sharp";
import { isIdentity, type Orientation } from "../shared/transform";

/** Apply rotate-then-mirror losslessly (PNG). Two passes keep the order explicit. */
export async function applyOrientation(source: Buffer, o: Orientation) {
  if (isIdentity(o)) {
    const m = await sharp(source).metadata();
    return { data: source, width: m.width!, height: m.height! };
  }
  let data = source;
  if (o.rotate) data = await sharp(data).rotate(o.rotate).png({ compressionLevel: 1 }).toBuffer();
  if (o.flipH || o.flipV) {
    let img = sharp(data);
    if (o.flipH) img = img.flop();
    if (o.flipV) img = img.flip();
    data = await img.png({ compressionLevel: 1 }).toBuffer();
  }
  const { width, height } = await sharp(data).metadata();
  return { data, width: width!, height: height! };
}
