import sharp from "sharp";
import { ambientExtend } from "@/lib/server/ambientExtend";
import { assertSmartScaleFits } from "@/lib/server/smartFits";
import { toUserMessage, UserError } from "@/lib/server/errors";
import { applyOrientation } from "@/lib/server/orient";
import { smartScale } from "@/lib/server/smartScale";
import { normalizeUpload, readRequest } from "@/lib/server/validate";
import { DEFAULT_PLACEMENT } from "@/lib/shared/geometry";
import { validateResolution } from "@/lib/shared/resolutions";
import { parseOrientation } from "@/lib/shared/transform";
import type { Placement } from "@/lib/shared/types";

export const runtime = "nodejs";

const PREVIEW_MAX = 1000;

/**
 * Fast, small render of the real result for Ambient Extend and Smart Scale,
 * so the workspace shows filled sides instead of placeholders. Nothing is
 * stored. AI Fill takes tens of seconds, so the client
 * shows the Ambient preview under striped sides.
 */
export async function POST(req: Request) {
  try {
    const { file, params: b } = await readRequest(req);
    const method = b.method === "smart" ? "smart" : "ambient";
    const tw = Number(b.width);
    const th = Number(b.height);
    const resErr = validateResolution(tw, th);
    if (resErr) throw new UserError(resErr);
    const orientation = parseOrientation(b.orientation);
    if (!orientation) throw new UserError("Invalid flip or rotation.");
    const p = (b.placement ?? {}) as Record<string, unknown>;
    const placement: Placement = {
      scale: Number.isFinite(p.scale) ? Number(p.scale) : DEFAULT_PLACEMENT.scale,
      x: Number.isFinite(p.x) ? Number(p.x) : DEFAULT_PLACEMENT.x,
      y: Number.isFinite(p.y) ? Number(p.y) : DEFAULT_PLACEMENT.y,
    };

    const src = await normalizeUpload(file, true);
    // Work from a small copy: previews only need ~1000 px.
    const k = Math.min(1, (PREVIEW_MAX * 1.2) / Math.max(src.width, src.height));
    const small = await sharp(src.buffer)
      .resize(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)))
      .png({ compressionLevel: 1 })
      .toBuffer();
    const o = await applyOrientation(small, orientation);

    const s = Math.min(1, PREVIEW_MAX / tw);
    const pw = Math.max(2, Math.round(tw * s));
    const ph = Math.max(2, Math.round(th * s));
    let png: Buffer;
    if (method === "smart") {
      assertSmartScaleFits(o.width, o.height, tw, th);
      png = (await smartScale(o.data, o.width, o.height, pw, ph)).data;
    } else {
      png = (await ambientExtend(o.data, o.width, o.height, pw, ph, placement)).data;
    }
    const jpg = await sharp(png).jpeg({ quality: 82 }).toBuffer();
    return new Response(new Uint8Array(jpg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
    });
  } catch (err) {
    const { message, status } = toUserMessage(err);
    return Response.json({ error: message }, { status });
  }
}
