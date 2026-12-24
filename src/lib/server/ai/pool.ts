import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { PlacementLayout } from "../../shared/geometry";
import { UserError } from "../errors";
import type { AiProgress } from "./aiFill";

export type WorkerJob = { id: number; source: Uint8Array } & (
  | { task: "fill"; targetW: number; targetH: number; layout: PlacementLayout }
  | { task: "upscale"; scale: number }
  | { task: "smart"; srcW: number; srcH: number; targetW: number; targetH: number }
);

export type WorkerReply =
  | { id: number; type: "progress"; stage: "downloading" | "generating" | "upscaling"; message: string; fraction?: number }
  | { id: number; type: "done"; data: Uint8Array; width: number; height: number; extra: Record<string, unknown> }
  | { id: number; type: "error"; message: string; user: boolean };

type Pending = {
  onProgress?: AiProgress;
  resolve: (r: { data: Buffer; width: number; height: number; extra: Record<string, unknown> }) => void;
  reject: (e: Error) => void;
};

let worker: Worker | null = null;
let starting: Promise<Worker> | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

const ROOT = /*turbopackIgnore: true*/ process.cwd();
const WORKER_FILE = path.join(/*turbopackIgnore: true*/ ROOT, ".ai-worker", "worker.mjs");

/**
 * The thread runs a separately bundled file (scripts/build-worker.mjs), since
 * the Next.js bundler can't start worker threads itself. Production builds
 * make it ahead of time; development rebuilds it on first use.
 */
async function workerFile() {
  if (process.env.NODE_ENV === "production" && fs.existsSync(/*turbopackIgnore: true*/ WORKER_FILE)) return WORKER_FILE;
  const builder = path.join(/*turbopackIgnore: true*/ ROOT, "src/lib/server/ai/buildWorker.mjs");
  const { buildWorker } = await import(/*turbopackIgnore: true*/ /*webpackIgnore: true*/ builder);
  return (await buildWorker(ROOT)) as string;
}

/** Output size (pixels) from which a small host needs nearly all its memory for one picture. */
const BIG = 8_000_000;
let used = false;

/** On small hosts, give back what earlier pictures left in memory before a big one. */
async function freshFor(job: { targetW?: number; targetH?: number }) {
  if (!process.env.VERCEL || !used || !worker || pending.size > 1 || (job.targetW ?? 0) * (job.targetH ?? 0) < BIG) return;
  const old = worker;
  worker = null;
  used = false;
  old.removeAllListeners("exit");
  await old.terminate();
}

function getWorker() {
  if (worker) return Promise.resolve(worker);
  starting ??= workerFile()
    .then((file) => {
      const w = new Worker(file);
      w.on("message", (m: WorkerReply) => {
        const p = pending.get(m.id);
        if (!p) return;
        if (m.type === "progress") p.onProgress?.(m.stage, m.message, m.fraction);
        else {
          pending.delete(m.id);
          if (m.type === "done") p.resolve({ data: Buffer.from(m.data.buffer, m.data.byteOffset, m.data.byteLength), width: m.width, height: m.height, extra: m.extra });
          else p.reject(m.user ? new UserError(m.message) : new Error(m.message));
        }
      });
      const fail = (e: Error) => {
        // The thread died (e.g. out of memory): fail its jobs and start fresh next time.
        for (const p of pending.values()) p.reject(e);
        pending.clear();
        worker = null;
      };
      w.on("error", fail);
      w.on("exit", (code) => code !== 0 && fail(new Error(`Processing thread stopped (${code}).`)));
      worker = w;
      return w;
    })
    .finally(() => (starting = null));
  return starting;
}

type JobInput = WorkerJob extends infer J ? (J extends WorkerJob ? Omit<J, "id" | "source"> : never) : never;

/** Run a heavy job on the background thread, off the request-handling thread. */
export function runOffThread(source: Buffer, job: JobInput, onProgress?: AiProgress) {
  return new Promise<{ data: Buffer; width: number; height: number; extra: Record<string, unknown> }>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { onProgress, resolve, reject });
    freshFor("targetW" in job ? job : {}).then(getWorker).then(
      // Copy: the source buffer may be a view into a pooled allocation.
      (w) => {
        used = true;
        w.postMessage({ ...job, id, source: new Uint8Array(source) } as WorkerJob);
      },
      (e) => {
        pending.delete(id);
        reject(e);
      },
    );
  });
}
