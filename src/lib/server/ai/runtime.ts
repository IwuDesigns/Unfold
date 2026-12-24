import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as ort from "onnxruntime-node";
import sharp from "sharp";
import { LAMA_SIZE } from "./lama";
import { resize, type RGB } from "./image";
import { ESRGAN_TILE } from "./upscale";

/**
 * Free, open-source AI models run on this server with ONNX Runtime (native,
 * CPU). No paid service, no per-image cost.
 *
 * - LaMa inpainting (Apache-2.0), OpenCV's int8 export, 92.6 MB — downloaded
 *   into models/ on install (scripts/fetch-models.mjs) or on first use.
 * - Real-ESRGAN General x4v3 (BSD-3-Clause), 5 MB — shipped in models/esrgan.
 * - U²-Net-p (Apache-2.0), 4.6 MB — finds the main subject; in models/u2net.
 */

const MODELS_DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), "models");
const LAMA = {
  file: path.join(/*turbopackIgnore: true*/ MODELS_DIR, "lama.onnx"),
  url: "https://huggingface.co/opencv/inpainting_lama/resolve/main/inpainting_lama_2025jan.onnx",
  bytes: 92_591_623,
};
const ESRGAN = path.join(/*turbopackIgnore: true*/ MODELS_DIR, "esrgan", "real_esrgan_general_x4v3.onnx");

// Leave one core free on bigger machines so the rest of the server stays snappy.
const cores = os.availableParallelism();
// Vercel shows more cores than it lets a function use; extra threads then only wait for each other.
const small = !!process.env.VERCEL;
// Every picture is different, so remembering earlier ones only costs memory.
if (small) {
  sharp.cache(false);
  sharp.concurrency(1);
}
const threads = small ? 1 : Math.max(1, Number(process.env.AI_THREADS) || (cores >= 4 ? cores - 1 : cores));
const options: ort.InferenceSession.SessionOptions = {
  executionProviders: ["cpu"],
  graphOptimizationLevel: "all",
  intraOpNumThreads: threads,
  // Give memory back between pictures where there is little of it.
  ...(small ? { interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false } : {}),
  logSeverityLevel: 3,
};

let lama: Promise<ort.InferenceSession> | null = null;
let esrgan: Promise<ort.InferenceSession> | null = null;
let u2net: Promise<ort.InferenceSession> | null = null;

async function ensureLamaFile(onDownload?: (got: number, total: number) => void) {
  const st = await fs.stat(/*turbopackIgnore: true*/ LAMA.file).catch(() => null);
  if (st?.size === LAMA.bytes) return;
  // First use on a fresh server: fetch it once (same as scripts/fetch-models.mjs).
  await fs.mkdir(/*turbopackIgnore: true*/ MODELS_DIR, { recursive: true });
  const res = await fetch(LAMA.url);
  if (!res.ok || !res.body) throw new Error(`Couldn't download the AI model (${res.status}).`);
  const chunks: Buffer[] = [];
  let got = 0;
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(c));
    got += c.length;
    onDownload?.(got, LAMA.bytes);
  }
  const buf = Buffer.concat(chunks);
  if (buf.length !== LAMA.bytes) throw new Error("The AI model download was incomplete. Please try again.");
  const part = `${LAMA.file}.${process.pid}.part`;
  await fs.writeFile(/*turbopackIgnore: true*/ part, buf);
  await fs.rename(/*turbopackIgnore: true*/ part, LAMA.file);
}

let heavy = 0;

/**
 * Small hosts put several visitors on one 2 GB machine, where two conversions
 * at once run out of memory and take each other down. There, a busy machine
 * says so right away (null) and the visitor's page tries again; waiting here
 * would use up the time allowed for the request.
 */
export function claimMachine(): (() => void) | null {
  if (small && heavy > 0) return null;
  heavy++;
  let held = true;
  return () => {
    if (held) heavy--;
    held = false;
  };
}

/** LaMa session, loaded once and kept in memory. */
export function lamaSession(onDownload?: (got: number, total: number) => void) {
  if (!lama) {
    lama = ensureLamaFile(onDownload).then(() => ort.InferenceSession.create(LAMA.file, options));
    lama.catch(() => (lama = null));
  }
  return lama;
}

export function esrganSession() {
  if (!esrgan) {
    esrgan = ort.InferenceSession.create(ESRGAN, options);
    esrgan.catch(() => (esrgan = null));
  }
  return esrgan;
}

/** Main-subject map (0..1) for an upright picture, same size as the input. */
export async function findSubject(im: RGB): Promise<Float32Array> {
  if (!u2net) {
    u2net = ort.InferenceSession.create(path.join(/*turbopackIgnore: true*/ MODELS_DIR, "u2net", "u2netp.onnx"), options);
    u2net.catch(() => (u2net = null));
  }
  const s = await u2net;
  const N = 320;
  const small = resize(im, N, N);
  const x = new Float32Array(3 * N * N);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) x[c * N * N + i] = (small.data[i * 3 + c] - mean[c]) / std[c];
  const res = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, N, N]) });
  const map = res[s.outputNames[0]].data as Float32Array;
  const out = new Float32Array(im.w * im.h);
  for (let y = 0; y < im.h; y++)
    for (let xx = 0; xx < im.w; xx++)
      out[y * im.w + xx] = map[Math.min(N - 1, Math.floor(((y + 0.5) * N) / im.h)) * N + Math.min(N - 1, Math.floor(((xx + 0.5) * N) / im.w))];
  return out;
}

export async function runLama(s: ort.InferenceSession, image: Float32Array, mask: Float32Array) {
  const N = LAMA_SIZE;
  const out = await s.run({
    image: new ort.Tensor("float32", image, [1, 3, N, N]),
    mask: new ort.Tensor("float32", mask, [1, 1, N, N]),
  });
  return out.output.data as Float32Array;
}

export async function runEsrgan(s: ort.InferenceSession, tile: Float32Array) {
  const T = ESRGAN_TILE;
  const out = await s.run({ image: new ort.Tensor("float32", tile, [1, 3, T, T]) });
  return out.upscaled_image.data as Float32Array;
}

// ------------------------------------------------------------------ queue
// AI jobs use every CPU core, so they run one (or AI_CONCURRENCY) at a time;
// others wait in line and are told their position.

const limit = Math.max(1, Number(process.env.AI_CONCURRENCY) || 1);
let active = 0;
const waiting: (() => void)[] = [];

export async function withAiSlot<T>(fn: () => Promise<T>, onWait?: (ahead: number) => void, signal?: AbortSignal): Promise<T> {
  if (active >= limit) {
    await new Promise<void>((resolve, reject) => {
      const go = () => {
        signal?.removeEventListener("abort", cancel);
        resolve();
      };
      const cancel = () => {
        const i = waiting.indexOf(go);
        if (i >= 0) waiting.splice(i, 1);
        reject(new Error("aborted"));
      };
      waiting.push(go);
      signal?.addEventListener("abort", cancel);
      onWait?.(waiting.length);
    });
  }
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}
