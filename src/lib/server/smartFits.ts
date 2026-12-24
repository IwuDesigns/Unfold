import { SMART_SCALE_MAX, shapeStretch } from "../shared/geometry";
import { UserError } from "./errors";

// On its own so the preview doesn't load the AI engine, which is only packed with the converter.
export function assertSmartScaleFits(sw: number, sh: number, tw: number, th: number) {
  const f = shapeStretch(sw, sh, tw, th);
  if (f > SMART_SCALE_MAX + 1e-6) {
    throw new UserError(
      `This image's shape is ${f.toFixed(1)}× different from the screen — too much for Smart Scale ` +
        `(up to ${SMART_SCALE_MAX}×). Use AI Fill or Ambient Extend instead.`,
    );
  }
}
