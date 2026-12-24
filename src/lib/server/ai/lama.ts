/** LaMa's fixed input size: windows of 512×512. */
export const LAMA_SIZE = 512;

/** image: CHW 3×512×512 in 0..1; mask: 512×512, 1 = fill. Returns CHW in 0..255. */
export type Inpaint = (image: Float32Array, mask: Float32Array) => Promise<Float32Array>;
