import { brokenReason, cutShort, fileProblem } from "../shared/fileKind";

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
  // Not toBlob(): Chrome puts that off for seconds while anything on the page is moving, like the spinner.
  const url = canvas.toDataURL("image/jpeg", quality);
  canvas.width = canvas.height = 0; // iPhones hold on to canvas memory otherwise
  if (!url.startsWith("data:image/jpeg")) throw new Error("This device ran out of memory preparing the image. Upload a smaller copy, or try on a computer.");
  return (await fetch(url)).blob();
}

/**
 * What is sent for processing: the file itself, or when that is too big to send,
 * a high-quality JPEG of it at full size (smaller only as a last resort).
 */
export async function fitForSending(file: File, src: string): Promise<Blob> {
  if (file.size <= MAX_SEND) return file;
  // Browsers quietly show half a picture, and what is sent from here on looks whole to the server.
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (cutShort(bytes)) throw new Error(brokenReason(bytes));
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

/**
 * Read the chosen file and check that it is a picture we can use. Returns a copy
 * held in memory, as phones can lose access to files kept in a cloud gallery.
 */
export async function readFile(file: File): Promise<File> {
  const read = async (part: Blob) => {
    try {
      return new Uint8Array(await part.arrayBuffer());
    } catch {
      throw new Error("Your device wouldn't let this file be read. If it's stored in the cloud (such as Google Photos or iCloud), download it to your device first, then upload it.");
    }
  };
  const problem = fileProblem(await read(file.slice(0, 1000)), file.name, file.size);
  if (problem) throw new Error(problem);
  const bytes = await read(file);
  return new File([bytes], file.name, { type: file.type });
}

async function open(src: string) {
  const img = new Image();
  const loaded = new Promise<boolean>((r) => {
    img.onload = () => r(true);
    img.onerror = () => r(false);
  });
  img.src = src;
  if ((await loaded) && img.naturalWidth > 0) return img;
  const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
  throw new Error(
    cutShort(bytes)
      ? brokenReason(bytes)
      : "Your browser couldn't open this image. It may be damaged, or too large for this device's memory. Take a screenshot of it and upload that, or try on a computer.",
  );
}
