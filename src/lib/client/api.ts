import type { ConvertEvent, Placement, SourceInfo, ConversionMethod } from "../shared/types";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || (res.status === 504 ? "This one took too long for the server. Try AI Fill again or choose a smaller screen size." : null) || (res.status === 413 ? "This image is too large to send. Please upload a smaller copy." : `Unfold's server had a problem (error ${res.status}). Your image is fine; please try again in a minute.`));
  return body as T;
}

function pack(file: Blob, params?: object) {
  const form = new FormData();
  form.append("file", file, "wallpaper");
  if (params) form.append("params", JSON.stringify(params));
  return form;
}

/** Have the server check the picture. Nothing is stored there. */
export async function checkSource(file: Blob): Promise<Omit<SourceInfo, "id">> {
  const res = await fetch("/api/upload", { method: "POST", body: pack(file) }).catch(() => {
    throw new Error("The image couldn't be sent. Check your internet connection, then try again.");
  });
  return json(res);
}

export type ConvertRequest = {
  method: ConversionMethod;
  width: number;
  height: number;
  placement?: Placement;
  orientation?: import("../shared/transform").Orientation;
  enhance?: import("../shared/quality").Enhance;
};

/** A finished wallpaper. The files live in this browser tab only. */
export type Result = Extract<ConvertEvent, { type: "done" }> & { png: string; jpg: string; pngFile: Blob; jpgFile: Blob };

export function discardResult(r: Result) {
  URL.revokeObjectURL(r.png);
  URL.revokeObjectURL(r.jpg);
}

const MAX_WAIT_MS = 6 * 60_000;

/** Start a conversion: a progress stream, then the finished files in the same response. */
export async function convert(file: Blob, req: ConvertRequest, onEvent: (e: ConvertEvent) => void, signal: AbortSignal): Promise<Result> {
  try {
    return await attempt(file, req, onEvent, signal);
  } catch (e) {
    // The server stopped halfway (out of memory, restarted): once more, on a fresh one.
    if (!(e instanceof Interrupted) || signal.aborted) throw e;
    onEvent({ type: "stage", stage: "preparing", message: "The server was interrupted. Trying once more" });
    return attempt(file, req, onEvent, signal);
  }
}

class Interrupted extends Error {
  constructor() {
    super("The conversion ended unexpectedly. Please try again.");
  }
}

async function attempt(file: Blob, req: ConvertRequest, onEvent: (e: ConvertEvent) => void, signal: AbortSignal): Promise<Result> {
  let res: Response;
  for (const since = Date.now(); ; ) {
    res = await fetch("/api/convert", { method: "POST", body: pack(file, req), signal });
    // Another visitor's wallpaper is being made: wait our turn.
    if (res.status !== 503 || Date.now() - since > MAX_WAIT_MS) break;
    onEvent({ type: "stage", stage: "preparing", message: "Waiting for another wallpaper to finish" });
    await new Promise((r) => setTimeout(r, 5000 + Math.random() * 3000));
    signal.throwIfAborted();
  }
  if (!res.ok || !res.body) await json(res);

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let line: Uint8Array<ArrayBuffer>[] = [];
  const files: Uint8Array<ArrayBuffer>[] = [];
  let done: Extract<ConvertEvent, { type: "done" }> | null = null;
  for (;;) {
    const { value, done: end } = await reader.read().catch((e) => {
      throw signal.aborted ? e : new Interrupted();
    });
    if (end) break;
    let rest = value;
    while (!done) {
      const nl = rest.indexOf(10);
      line.push(nl < 0 ? rest : rest.subarray(0, nl));
      if (nl < 0) break;
      const text = decoder.decode(await new Blob(line).arrayBuffer()).trim();
      line = [];
      rest = rest.subarray(nl + 1);
      if (!text) continue;
      const event = JSON.parse(text) as ConvertEvent;
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") done = event;
      onEvent(event);
    }
    if (done && rest.length) files.push(rest);
  }
  const all = new Blob(files);
  if (!done || all.size !== done.bytes + done.jpgBytes) throw new Interrupted();
  const pngFile = all.slice(0, done.bytes, "image/png");
  const jpgFile = all.slice(done.bytes, all.size, "image/jpeg");
  return { ...done, pngFile, jpgFile, png: URL.createObjectURL(pngFile), jpg: URL.createObjectURL(jpgFile) };
}

/** Small rendered preview of the real result (Ambient Extend / Smart Scale). */
export async function fetchPreview(
  file: Blob,
  req: {
    method: "ambient" | "smart";
    width: number;
    height: number;
    placement?: Placement;
    orientation?: import("../shared/transform").Orientation;
  },
  signal: AbortSignal,
): Promise<string> {
  const res = await fetch("/api/preview", { method: "POST", body: pack(file, req), signal });
  if (!res.ok) await json(res);
  return URL.createObjectURL(await res.blob());
}
