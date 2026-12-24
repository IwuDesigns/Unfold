export type ResolutionPreset = {
  id: string;
  label: string;
  width: number;
  height: number;
  hint: string;
};

export const RESOLUTION_PRESETS: ResolutionPreset[] = [
  { id: "fhd", label: "Full HD", width: 1920, height: 1080, hint: "Most laptops & 24″ monitors" },
  { id: "qhd", label: "QHD", width: 2560, height: 1440, hint: "27″ monitors" },
  { id: "uhd", label: "4K UHD", width: 3840, height: 2160, hint: "4K monitors & TVs" },
  { id: "ultrawide", label: "Ultrawide", width: 3440, height: 1440, hint: "34″ ultrawide monitors" },
  { id: "5k", label: "5K", width: 5120, height: 2880, hint: "iMac 27″ & Studio Display" },
];

export const CUSTOM_LIMITS = {
  minWidth: 640,
  maxWidth: 7680,
  minHeight: 360,
  maxHeight: 4320,
} as const;

export function validateResolution(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return "Width and height must be whole numbers.";
  }
  const { minWidth, maxWidth, minHeight, maxHeight } = CUSTOM_LIMITS;
  if (width < minWidth || width > maxWidth) {
    return `Width must be between ${minWidth} and ${maxWidth} px.`;
  }
  if (height < minHeight || height > maxHeight) {
    return `Height must be between ${minHeight} and ${maxHeight} px.`;
  }
  if (width < height) {
    return "Desktop wallpapers are landscape — width should be at least the height.";
  }
  return null;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

const NAMED_RATIOS: [number, string][] = [
  [16 / 9, "16:9"],
  [16 / 10, "16:10"],
  [21 / 9, "21:9"],
  [3440 / 1440, "21:9"],
  [2560 / 1080, "21:9"],
  [32 / 9, "32:9"],
  [4 / 3, "4:3"],
  [3 / 2, "3:2"],
  [5 / 4, "5:4"],
  [1, "1:1"],
  [9 / 16, "9:16"],
  [9 / 19.5, "9:19.5"],
  [9 / 20, "9:20"],
  [9 / 21, "9:21"],
  [3 / 4, "3:4"],
  [2 / 3, "2:3"],
];

/** Human-friendly aspect ratio, e.g. 3440×1440 → "21:9", 1170×2532 → "9:19.5". */
export function aspectLabel(width: number, height: number): string {
  const ratio = width / height;
  for (const [value, label] of NAMED_RATIOS) {
    if (Math.abs(ratio - value) / value < 0.012) return label;
  }
  for (const [value, label] of [[16 / 10, "16:10"], [16 / 9, "16:9"], [3 / 2, "3:2"], [21 / 9, "21:9"], [4 / 3, "4:3"]] as const) {
    if (Math.abs(ratio - value) / value < 0.04) return `≈${label}`;
  }
  const d = gcd(width, height);
  const w = width / d;
  const h = height / d;
  if (w <= 64 && h <= 64) return `${w}:${h}`;
  return ratio >= 1 ? `${ratio.toFixed(2)}:1` : `1:${(1 / ratio).toFixed(2)}`;
}

export function formatDims(width: number, height: number): string {
  return `${width} × ${height}`;
}
