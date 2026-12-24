/** 8-bit RGB pixels. */
export type Pixels = { w: number; h: number; data: Uint8Array };

export function transposePixels(im: Pixels): Pixels {
  const out = new Uint8Array(im.data.length);
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++) for (let c = 0; c < 3; c++) out[(x * im.h + y) * 3 + c] = im.data[(y * im.w + x) * 3 + c];
  return { w: im.h, h: im.w, data: out };
}
