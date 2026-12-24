const DAMAGED = "This HEIC photo couldn't be opened. It may be damaged, or too large for this device's memory. Take a screenshot of it and upload that, or save it as a JPG first.";

/** iPhones save in the wider Display P3 colours. Told by how deep the red is in the file's own colour profile. */
function isDisplayP3(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const is = (at: number, word: string) => [...word].every((c, i) => b[at + i] === c.charCodeAt(0));
  for (let i = 36; i + 100 < Math.min(b.length, 500_000); i++) {
    if (!is(i, "acsp")) continue; // the mark inside every ICC profile
    const start = i - 36;
    const tags = Math.min(100, v.getUint32(start + 128));
    for (let t = start + 132, n = 0; n < tags && t + 12 <= b.length; t += 12, n++) {
      const at = start + v.getUint32(t + 4);
      if (is(t, "rXYZ") && at + 12 <= b.length) return v.getInt32(at + 8) / 65536 > 0.48; // sRGB 0.436, P3 0.515
    }
  }
  return false;
}

/**
 * The picture inside a HEIC file. For browsers that can't open HEIC themselves
 * (all but Safari): the decoder, about 0.7 MB, is only fetched when this runs.
 */
export async function decodeHeic(bytes: Uint8Array<ArrayBuffer>): Promise<HTMLCanvasElement> {
  const worker = new Worker(new URL("./heic.worker.ts", import.meta.url), { type: "module" });
  try {
    const out = await new Promise<{ width: number; height: number; data: ArrayBuffer } | null>((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = () => reject(new Error("The HEIC converter couldn't start. Check your internet connection, then try again."));
      worker.postMessage(bytes);
    });
    if (!out) throw new Error(DAMAGED);
    const canvas = document.createElement("canvas");
    canvas.width = out.width;
    canvas.height = out.height;
    // The canvas is sRGB, so the browser converts the colours here.
    const pixels = new ImageData(new Uint8ClampedArray(out.data), out.width, out.height, { colorSpace: isDisplayP3(bytes) ? "display-p3" : "srgb" });
    canvas.getContext("2d")!.putImageData(pixels, 0, 0);
    return canvas;
  } finally {
    worker.terminate();
  }
}
