import { DEFAULT_PLACEMENT, layoutPlacement } from "../shared/geometry";
import { parseOrientation, type Orientation } from "../shared/transform";
import { validateResolution } from "../shared/resolutions";
import type { ConversionMethod, ConvertEvent, Placement } from "../shared/types";
import { runOffThread } from "./ai/pool";
import { cleanEdgeLines } from "./ai/edges";
import { withAiSlot } from "./ai/runtime";
import { UserError } from "./errors";
import { assertSmartScaleFits } from "./smartFits";
import { ambientExtend } from "./ambientExtend";
import { applyOrientation } from "./orient";
import { enhanceSource } from "./enhance";
import { enlargementFor, parseEnhance, type Enhance } from "../shared/quality";
import { exportImage } from "./encode";
import type { NormalizedImage } from "./validate";

/** 5K. AI Fill needs about 1.5 GB for it and 2.7 GB for 8K; functions on Vercel's free plan have 2 GB. */
const AI_MAX_PX_SMALL_HOST = 5120 * 2880;

export type ConvertParams = {
  method: ConversionMethod;
  width: number;
  height: number;
  placement?: Placement;
  orientation: Orientation;
  enhance: Enhance;
};

export function parseConvertParams(body: unknown): ConvertParams {
  const b = (body ?? {}) as Record<string, unknown>;
  const method = b.method === "ai" || b.method === "ambient" || b.method === "smart" ? b.method : null;
  if (!method) throw new UserError("Choose a conversion method.");
  const width = Number(b.width);
  const height = Number(b.height);
  const resErr = validateResolution(width, height);
  if (resErr) throw new UserError(resErr);
  if (method === "ai" && process.env.VERCEL && width * height > AI_MAX_PX_SMALL_HOST) {
    throw new UserError("AI Fill goes up to 5K (5120 × 2880) on this site. Choose a smaller size, or use Ambient Extend.");
  }

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  let placement: Placement | undefined;
  if (b.placement && typeof b.placement === "object") {
    const p = b.placement as Record<string, unknown>;
    placement = { scale: num(p.scale), x: num(p.x), y: num(p.y) };
    if (Object.values(placement).some(Number.isNaN)) throw new UserError("Invalid placement.");
  }
  const orientation = parseOrientation(b.orientation);
  if (!orientation) throw new UserError("Invalid flip or rotation.");
  const enhance = parseEnhance(b.enhance);
  if (!enhance) throw new UserError("Invalid enhancement option.");
  return { method, width, height, placement, orientation, enhance };
}

/**
 * Run a conversion, reporting progress through `emit`. Returns the finished
 * wallpaper as PNG and JPEG; nothing is kept on the server.
 */
export async function runConversion(
  source: NormalizedImage,
  params: ConvertParams,
  emit: (e: ConvertEvent) => void,
  signal?: AbortSignal,
) {
  // Flip / rotate first, so everything below works on what the user sees.
  const oriented = await applyOrientation(source.buffer, params.orientation);
  const { width: tw, height: th } = params;
  // AI Fill grows one axis at a time, so the image always fills the other.
  const placement = params.method === "ai" ? { ...(params.placement ?? DEFAULT_PLACEMENT), scale: 1 } : (params.placement ?? DEFAULT_PLACEMENT);
  if (params.method === "smart") assertSmartScaleFits(oriented.width, oriented.height, tw, th);

  // How much the original must be enlarged; enhance it up to that size first.
  const upscale = enlargementFor(params.method, oriented.width, oriented.height, tw, th, placement);
  const usesAi = params.method === "ai" || (params.enhance === "ai" && upscale > 1.05);
  const aiProgress = (stage: "downloading" | "generating" | "upscaling", message: string, fraction?: number) =>
    emit({ type: "stage", stage, message, fraction });

  const work = async () => {
    if (params.enhance !== "off" && upscale > 1.05) {
      emit({
        type: "stage",
        stage: "enhancing",
        message: params.enhance === "ai" ? "AI is rebuilding detail" : "Sharpening detail for the larger size",
      });
    }
    const enhanced = await enhanceSource(oriented.data, oriented.width, oriented.height, upscale, params.enhance, (_s, message, fraction) =>
      emit({ type: "stage", stage: "enhancing", message, fraction }),
    );
    signal?.throwIfAborted();
    const src = { data: enhanced.data };
    const { width: sw, height: sh } = enhanced;

    let out: { data: Buffer; width: number; height: number };

    if (params.method === "smart") {
      emit({ type: "stage", stage: "scaling", message: "Widening only the plain areas" });
      out = await runOffThread(src.data, { task: "smart", srcW: sw, srcH: sh, targetW: tw, targetH: th });
    } else if (params.method === "ambient") {
      emit({ type: "stage", stage: "extending", message: "Continuing colour and light past the edges" });
      out = await ambientExtend(src.data, sw, sh, tw, th, placement);
    } else {
      const layout = layoutPlacement(sw, sh, tw, th, placement);
      const clean = await cleanEdgeLines(src.data, layout.open);
      // Comes back finished: the original is in it, untouched except where a cut-off subject fades out.
      out = await runOffThread(clean, { task: "fill", targetW: tw, targetH: th, layout }, aiProgress);
      signal?.throwIfAborted();
    }
    return { out, enhanced };
  };

  // AI work uses every CPU core, so AI jobs take turns.
  const { out, enhanced } = usesAi
    ? await withAiSlot(
        work,
        (ahead) =>
          emit({
            type: "stage",
            stage: "preparing",
            message: `Waiting for ${ahead === 1 ? "1 other conversion" : `${ahead} other conversions`} to finish`,
          }),
        signal,
      )
    : await work();

  if (out.width !== tw || out.height !== th) {
    throw new Error(`Output size mismatch: ${out.width}x${out.height}, expected ${tw}x${th}`);
  }

  emit({ type: "stage", stage: "encoding", message: "Saving full-resolution PNG" });
  const jpg = await exportImage(out.data, "jpg");
  emit({
    type: "done",
    width: out.width,
    height: out.height,
    method: params.method,
    bytes: out.data.length,
    jpgBytes: jpg.length,
    upscale: Math.round(upscale * 100) / 100,
    enhance: enhanced.applied,
    ...(enhanced.note ? { enhanceNote: enhanced.note } : {}),
  });
  return { png: out.data, jpg };
}
