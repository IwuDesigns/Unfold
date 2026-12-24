import sharp from "sharp";
import type { Metadata } from "sharp";
import { brokenReason, fileKind, fileProblem, MAX_UPLOAD_BYTES, MIN_SIDE } from "../shared/fileKind";
import { UserError } from "./errors";

export const MAX_INPUT_PIXELS = 120_000_000;
// Many phones write photos with small, harmless flaws that every viewer ignores.
// Accept those, and stop only for files whose picture really can't be read.
const OPEN = { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" } as const;

export type NormalizedImage = {
  buffer: Buffer; // lossless PNG, EXIF orientation applied, sRGB
  width: number;
  height: number;
  format: string;
  bytes: number;
};

/** Check an uploaded file by its decoded content (not its name or claimed type). */
async function readUpload(file: unknown) {
  if (!(file instanceof File)) throw new UserError("No image was attached.");
  // The first bytes are enough to refuse a file, without reading it all into memory.
  const problem = fileProblem(new Uint8Array(await file.slice(0, 1000).arrayBuffer()), "", file.size);
  if (problem) throw new UserError(problem, file.size > MAX_UPLOAD_BYTES ? 413 : 415);
  const input = Buffer.from(await file.arrayBuffer());
  if (fileKind(input) === "HEIC") throw new UserError("HEIC photos are converted in the browser before they are sent. Reload the page, then try again.", 415);
  const meta: Metadata = await decoding(input, () => sharp(input, OPEN).metadata());
  if ((meta.pages ?? 1) > 1) {
    throw new UserError("This is an animated image, and Unfold needs a still one. Take a screenshot of the frame you like, then upload that.", 415);
  }
  return { input, format: meta.format === "jpeg" ? "jpg" : (meta.format as string), bytes: file.size };
}

function tooSmall(width: number, height: number) {
  return new UserError(`This image is ${width} × ${height} px, which is too small to fill a desktop. Each side needs at least ${MIN_SIDE} px.`);
}

async function decoding<T>(input: Buffer, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof UserError) throw err;
    const why = err instanceof Error ? err.message : String(err);
    console.error("[unfold] unreadable image:", input.length, "bytes,", input.subarray(0, 12).toString("hex"), why.slice(0, 300));
    if (/pixel limit/i.test(why)) {
      throw new UserError(`This image has too many pixels: the limit is ${MAX_INPUT_PIXELS / 1_000_000} million. Please upload a smaller copy.`, 413);
    }
    throw new UserError(brokenReason(input), 415);
  }
}

/** Is this a picture we can use, and how big is it? Decodes it all, keeps nothing. */
export async function inspectUpload(file: unknown): Promise<Omit<NormalizedImage, "buffer">> {
  const { input, format, bytes } = await readUpload(file);
  return decoding(input, async () => {
    const { autoOrient } = await sharp(input, OPEN).metadata();
    await sharp(input, OPEN).resize(64, 64, { fit: "inside" }).raw().toBuffer();
    const { width, height } = autoOrient;
    if (Math.min(width, height) < MIN_SIDE) {
      throw tooSmall(width, height);
    }
    return { width, height, format, bytes };
  });
}

/**
 * The picture as a lossless sRGB PNG with its EXIF orientation applied.
 * Re-encoding also strips metadata such as GPS location. `preview`: a small
 * copy is fine.
 */
export async function normalizeUpload(file: unknown, preview = false): Promise<NormalizedImage> {
  const { input, format, bytes } = await readUpload(file);
  return decoding(input, async () => {
    const { data, info } = await sharp(input, OPEN)
      .rotate() // honour EXIF orientation
      .toColorspace("srgb")
      .png({ compressionLevel: preview ? 1 : 3 })
      .toBuffer({ resolveWithObject: true });
    if (!preview && Math.min(info.width, info.height) < MIN_SIDE) {
      throw tooSmall(info.width, info.height);
    }
    return { buffer: data, width: info.width, height: info.height, format, bytes };
  });
}

/** The two parts every processing request has: the picture and its settings. */
export async function readRequest(req: Request) {
  const form = await req.formData().catch(() => {
    throw new UserError("Upload failed — please try again.");
  });
  let params: unknown = null;
  try {
    params = JSON.parse(String(form.get("params")));
  } catch {
    /* checked by the caller */
  }
  return { file: form.get("file"), params: (params ?? {}) as Record<string, unknown> };
}
