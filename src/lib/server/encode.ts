import sharp from "sharp";
import type { Sharp } from "sharp";
import type { ExportFormat } from "../shared/types";

/** Lossless master used for storage and PNG export. */
export function encodeMasterPng(img: Sharp) {
  return img.png({ compressionLevel: 6, adaptiveFiltering: true }).toBuffer({ resolveWithObject: true });
}

/** Export the stored master in the requested format without resizing. */
export async function exportImage(master: Buffer, format: ExportFormat): Promise<Buffer> {
  if (format === "png") return master;
  return sharp(master)
    .flatten({ background: "#000000" })
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4", mozjpeg: true })
    .toBuffer();
}
