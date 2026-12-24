import { parseConvertParams, runConversion } from "@/lib/server/convert";
import { claimMachine } from "@/lib/server/ai/runtime";
import { toUserMessage } from "@/lib/server/errors";
import { normalizeUpload, readRequest } from "@/lib/server/validate";
import type { ConvertEvent } from "@/lib/shared/types";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Converts the picture sent with the request. The response streams progress as
 * NDJSON (one ConvertEvent per line); right after the final "done" line come the
 * finished PNG and JPEG themselves. Nothing is stored, so any server can answer
 * any request, and streaming keeps large results within hosting limits.
 */
export async function POST(req: Request) {
  const release = claimMachine();
  if (!release) return Response.json({ busy: true, error: "Busy with another wallpaper." }, { status: 503, headers: { "Retry-After": "6" } });
  let params: ReturnType<typeof parseConvertParams>;
  let source: Awaited<ReturnType<typeof normalizeUpload>>;
  try {
    const body = await readRequest(req);
    params = parseConvertParams(body.params);
    source = await normalizeUpload(body.file);
  } catch (err) {
    release();
    const { message, status } = toUserMessage(err);
    return Response.json({ error: message }, { status });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: ConvertEvent) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          /* client went away */
        }
      };
      try {
        emit({ type: "stage", stage: "preparing", message: "Reading your wallpaper" });
        const { png, jpg } = await runConversion(source, params, emit, req.signal);
        for (const file of [png, jpg]) for (let i = 0; i < file.length; i += 1 << 18) controller.enqueue(new Uint8Array(file.subarray(i, i + (1 << 18))));
      } catch (err) {
        if (!req.signal.aborted) emit({ type: "error", message: toUserMessage(err).message });
      } finally {
        release();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
