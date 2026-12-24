/** What a file really is, read from its first bytes. Its name and claimed type are often wrong. */
export type Kind = "PNG" | "JPG" | "WebP" | "GIF" | "HEIC" | "AVIF" | "TIFF" | "BMP" | "SVG" | "PSD" | "PDF" | "JPEG XL" | "video" | "web page" | "unknown";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MIN_SIDE = 300;

const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

export function fileKind(b: Uint8Array): Kind {
  if (b[0] === 0x89 && text(b, 1, 4) === "PNG") return "PNG";
  if (b[0] === 0xff && b[1] === 0xd8) return "JPG";
  if (text(b, 0, 4) === "RIFF") return text(b, 8, 12) === "WEBP" ? "WebP" : text(b, 8, 12) === "AVI " ? "video" : "unknown";
  if (text(b, 0, 4) === "GIF8") return "GIF";
  if (text(b, 4, 8) === "ftyp") {
    const brands = text(b, 8, Math.min(64, b.length));
    if (/avi[fs]/.test(brands)) return "AVIF";
    return /hei[cxms]|hev[cxms]|mif1|msf1/.test(brands) ? "HEIC" : "video";
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video";
  if (text(b, 0, 4) === "II*\0" || text(b, 0, 4) === "MM\0*") return "TIFF";
  if (text(b, 0, 4) === "8BPS") return "PSD";
  if (text(b, 0, 4) === "%PDF") return "PDF";
  if ((b[0] === 0xff && b[1] === 0x0a) || text(b, 4, 8) === "JXL ") return "JPEG XL";
  if (text(b, 0, 2) === "BM") return "BMP";
  const start = text(b, 0, Math.min(1000, b.length)).toLowerCase();
  if (/<!doctype html|<html/.test(start)) return "web page";
  return start.includes("<svg") ? "SVG" : "unknown";
}

const usable = (k: Kind) => k === "PNG" || k === "JPG" || k === "WebP" || k === "HEIC";
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Why this file can't be used, in words that say what to do about it. Null when its kind and size are fine. The first 1000 bytes are enough. */
export function fileProblem(b: Uint8Array, name = "", size = b.length): string | null {
  if (size === 0) return "This file is empty (0 bytes). It may not have finished downloading. Save the picture again, then upload the new copy.";
  const kind = fileKind(b);
  if (usable(kind)) {
    if (size <= MAX_UPLOAD_BYTES) return null;
    return `This image is ${mb(size)}. The limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB, so please upload a smaller copy.`;
  }
  const ext = /\.(png|jpe?g|webp|hei[cf])$/i.exec(name)?.[1].toUpperCase();
  const named = ext ? `, even though its name ends in .${ext.toLowerCase()}` : "";
  if (kind === "web page") return `This file is a web page, not an image${named}. Open the picture itself, save it, then upload that.`;
  if (kind === "video" || kind === "PDF") return `This file is a ${kind}, not an image${named}. Unfold accepts PNG, JPG, WebP and HEIC images.`;
  if (kind === "unknown") return `This file isn't an image format Unfold recognises${named}. Please upload a PNG, JPG, WebP or HEIC.`;
  const a = kind === "AVIF" || kind === "SVG" ? "an" : "a";
  return `This is ${a} ${kind} image${named}. Unfold accepts PNG, JPG, WebP and HEIC. Take a screenshot of it or save it as a JPG, then upload that.`;
}

/** Does the file stop before its picture ends? Anything after the picture (motion photos carry a video there) is ignored. */
export function cutShort(b: Uint8Array) {
  const kind = fileKind(b);
  const view = new DataView(b.buffer, b.byteOffset, b.length);
  if (kind === "WebP") return b.length < view.getUint32(4, true) + 8;
  if (kind === "HEIC") {
    // A chain of boxes, each starting with its size (0: up to the end, 1: a longer size follows).
    for (let i = 0; i + 8 <= b.length; ) {
      const size = view.getUint32(i);
      if (size === 0) return false;
      if (size === 1 && i + 16 > b.length) return true;
      i += size === 1 ? Number(view.getBigUint64(i + 8)) : Math.max(8, size);
      if (i > b.length) return true;
    }
    return false;
  }
  if (kind === "PNG") {
    for (let i = 8; i + 8 <= b.length; i += view.getUint32(i) + 12) if (text(b, i + 4, i + 8) === "IEND") return false;
    return true;
  }
  if (kind === "JPG") {
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff || b[i + 1] === 0xff || b[i + 1] === 0) i++;
      else if (b[i + 1] === 0xda) break; // the picture data starts here
      else i += 2 + view.getUint16(i + 2);
    }
    for (; i + 1 < b.length; i++) if (b[i] === 0xff && b[i + 1] === 0xd9) return false;
    return true;
  }
  return false;
}

/** Why a file of the right kind still can't be opened. */
export function brokenReason(b: Uint8Array): string {
  const kind = fileKind(b);
  return cutShort(b)
    ? `This ${kind} is incomplete: the end of the file is missing, usually because a download or transfer stopped early. Save the picture again, then upload the new copy.`
    : `This ${kind} is damaged: part of its picture data can't be read. Save it again from where you got it, or take a screenshot of it and upload that.`;
}
