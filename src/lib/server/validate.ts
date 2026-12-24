import sharp from "sharp";
import type { Metadata } from "sharp";
import { UserError } from "./errors";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 120_000_000;
export const MIN_SIDE = 300;
const ALLOWED_FORMATS = new Set(["png", "jpeg", "webp"]);
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);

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
  if (file.size === 0) throw new UserError("The file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new UserError(`Images must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`, 413);
  }
  if (file.type && !ALLOWED_MIME.has(file.type)) {
    throw new UserError("Only PNG, JPG and WebP images are supported.", 415);
  }

  const input = Buffer.from(await file.arrayBuffer());
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new UserError("This file couldn't be read as an image.", 415);
  }
  if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) {
    throw new UserError("Only PNG, JPG and WebP images are supported.", 415);
  }
  if ((meta.pages ?? 1) > 1) {
    throw new UserError("Animated images aren't supported. Please upload a still wallpaper.", 415);
  }
  return { input, format: meta.format === "jpeg" ? "jpg" : (meta.format as string), bytes: file.size };
}

async function decoding<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof UserError) throw err;
    if (err instanceof Error && /pixel limit/i.test(err.message)) {
      throw new UserError("The image has too many pixels to process.", 413);
    }
    throw new UserError("This image couldn't be decoded. It may be corrupted.", 415);
  }
}

/** Is this a picture we can use, and how big is it? Decodes it all, keeps nothing. */
export async function inspectUpload(file: unknown): Promise<Omit<NormalizedImage, "buffer">> {
  const { input, format, bytes } = await readUpload(file);
  return decoding(async () => {
    const { autoOrient } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).resize(64, 64, { fit: "inside" }).raw().toBuffer();
    const { width, height } = autoOrient;
    if (Math.min(width, height) < MIN_SIDE) {
      throw new UserError(`The image is too small — each side should be at least ${MIN_SIDE} px.`);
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
  return decoding(async () => {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate() // honour EXIF orientation
      .toColorspace("srgb")
      .png({ compressionLevel: preview ? 1 : 3 })
      .toBuffer({ resolveWithObject: true });
    if (!preview && Math.min(info.width, info.height) < MIN_SIDE) {
      throw new UserError(`The image is too small — each side should be at least ${MIN_SIDE} px.`);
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
