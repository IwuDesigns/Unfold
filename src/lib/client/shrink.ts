/** Hosts like Vercel refuse requests over 4.5 MB; leave room for the settings. */
const MAX_SEND = 4_200_000;
/** The largest canvas every browser (iPhones included) can draw. */
const MAX_CANVAS = 16_000_000;
const PREVIEW = 1200;

async function draw(img: HTMLImageElement, k: number, quality: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height); // the browser applies EXIF rotation
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
  canvas.width = canvas.height = 0; // iPhones hold on to canvas memory otherwise
  if (!blob) throw new Error("This image couldn't be prepared. Please try a smaller one.");
  return blob;
}

/**
 * What is sent for processing: the file itself, or when that is too big to send,
 * a high-quality JPEG of it at full size (smaller only as a last resort).
 */
export async function fitForSending(file: File, src: string): Promise<Blob> {
  if (file.size <= MAX_SEND) return file;
  const img = await open(src);
  let k = Math.min(1, Math.sqrt(MAX_CANVAS / (img.naturalWidth * img.naturalHeight)));
  for (;;) {
    for (const q of [0.97, 0.94, 0.9]) {
      const blob = await draw(img, k, q);
      if (blob.size <= MAX_SEND) return blob;
    }
    k *= 0.8;
  }
}

/** A small copy for the live preview, so moving a slider doesn't resend the whole picture. */
export async function previewCopy(src: string): Promise<Blob> {
  const img = await open(src);
  return draw(img, Math.min(1, PREVIEW / Math.max(img.naturalWidth, img.naturalHeight)), 0.9);
}

async function open(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => {
    throw new Error("This image couldn't be decoded. It may be corrupted.");
  });
  return img;
}
