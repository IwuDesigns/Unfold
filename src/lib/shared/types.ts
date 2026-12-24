export type ConversionMethod = "ai" | "ambient" | "smart";
export type ExportFormat = "png" | "jpg";

/**
 * Where the whole, unstretched original sits on the desktop canvas.
 * scale: 1 = original fills the full canvas height (or width, if narrower).
 * x / y: 0..1 position of the original within the free space.
 */
export type Placement = { scale: number; x: number; y: number };

export type SourceInfo = {
  /** Made in the browser; nothing is kept on the server. */
  id: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
};

export type ConvertStage =
  | "preparing"
  | "downloading" // server fetching the free AI model (first use on a new server only)
  | "enhancing"
  | "upscaling" // AI Fill: adding detail to the painted sides
  | "extending"
  | "scaling"
  | "generating" // AI Fill: painting the sides
  | "compositing"
  | "encoding";

export type ConvertEvent =
  | { type: "stage"; stage: ConvertStage; message: string; fraction?: number }
  | {
      type: "done";
      width: number;
      height: number;
      method: ConversionMethod;
      /** Size of the PNG and the JPEG, which follow this line in the response, in that order. */
      bytes: number;
      jpgBytes: number;
      /** How much the original's pixels were enlarged (1 = native). */
      upscale: number;
      /** Enhancement actually applied. */
      enhance: import("./quality").Enhance;
      /** Set when the requested enhancement couldn't be used. */
      enhanceNote?: string;
    }
  | { type: "error"; message: string };
