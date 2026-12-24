/**
 * Background thread for the heavy work (AI Fill, AI upscale, Smart Scale).
 *
 * ONNX Runtime and the pixel loops block whichever thread runs them for
 * seconds at a time. Run on the server's main thread, that froze every other
 * request (page loads, previews, downloads) while a conversion was going.
 * Here they run on their own thread, which also keeps the models loaded.
 */
import { parentPort } from "node:worker_threads";
import { smartScale } from "../smartScale";
import { UserError } from "../errors";
import { aiUpscale, paintBackground } from "./aiFill";
import type { WorkerJob, WorkerReply } from "./pool";

const port = parentPort!;
const buf = (u: Uint8Array) => Buffer.from(u.buffer, u.byteOffset, u.byteLength);

port.on("message", async (job: WorkerJob) => {
  const send = (m: WorkerReply) => port.postMessage(m);
  const progress = (stage: "downloading" | "generating" | "upscaling", message: string, fraction?: number) =>
    send({ id: job.id, type: "progress", stage, message, fraction });
  try {
    let data: Buffer;
    let width: number;
    let height: number;
    let extra: Record<string, unknown> = {};
    if (job.task === "fill") {
      data = await paintBackground(buf(job.source), job.targetW, job.targetH, job.layout, progress);
      width = job.targetW;
      height = job.targetH;
    } else if (job.task === "upscale") {
      ({ data, width, height } = await aiUpscale(buf(job.source), job.scale, progress));
    } else {
      const r = await smartScale(buf(job.source), job.srcW, job.srcH, job.targetW, job.targetH);
      ({ data, width, height } = r);
      extra = { scale: r.scale, factor: r.factor, vertical: r.vertical };
    }
    send({ id: job.id, type: "done", data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height, extra });
  } catch (e) {
    send({ id: job.id, type: "error", message: e instanceof Error ? e.message : String(e), user: e instanceof UserError });
  }
});
