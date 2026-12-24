import libheif from "libheif-js/libheif-wasm/libheif-bundle.mjs";

/** Decodes one HEIC photo off the page's own thread, then is thrown away with all its memory. */
const post = (msg: { width: number; height: number; data: ArrayBuffer } | null, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(msg, transfer);

/** Where part of a file can't be read the decoder leaves a solid block of one certain green and says nothing. */
function hasHoles(data: Uint8ClampedArray, width: number, height: number) {
  const STEP = 32;
  const SIDE = 8; // 8 samples in a row, over 8 rows: a block of about 256 px
  const above = new Uint16Array(Math.ceil(width / STEP));
  for (let y = 0; y < height; y += STEP) {
    let row = 0;
    for (let x = 0, c = 0; x < width; x += STEP, c++) {
      const i = (y * width + x) * 4;
      const green = data[i] === 0 && Math.abs(data[i + 1] - 135) <= 1 && data[i + 2] === 0;
      above[c] = green ? above[c] + 1 : 0;
      row = above[c] >= SIDE ? row + 1 : 0;
      if (row >= SIDE) return true;
    }
  }
  return false;
}

self.onmessage = async ({ data: file }: MessageEvent<Uint8Array>) => {
  try {
    // A file can hold several pictures (bursts, thumbnails); the primary one is what a gallery shows.
    const images = new (libheif().HeifDecoder)().decode(file);
    const image = images.find((i) => i.is_primary()) ?? images[0];
    const width = image.get_width();
    const height = image.get_height();
    const out = { data: new Uint8ClampedArray(width * height * 4), width, height };
    const ok = await new Promise((r) => image.display(out, r));
    if (ok && !hasHoles(out.data, width, height)) post({ width, height, data: out.data.buffer }, [out.data.buffer]);
    else post(null);
  } catch {
    post(null);
  }
};
