import sharp from "sharp";

/**
 * Synthetic portrait wallpapers for tests: layered gradient landscape with a
 * bright, saturated "subject" at a known vertical position.
 */
export async function makeWallpaper(
  width: number,
  height: number,
  format: "png" | "jpeg" | "webp",
  subjectY = 0.3,
  orientation?: number,
): Promise<Buffer> {
  const sy = Math.round(height * subjectY);
  const r = Math.round(width * 0.16);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1b1430"/><stop offset="0.6" stop-color="#6b3a4f"/><stop offset="1" stop-color="#f6c98d"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${width / 2}" cy="${sy}" r="${r}" fill="#ff3b6b"/>
    <circle cx="${width / 2 - r / 3}" cy="${sy - r / 4}" r="${r / 5}" fill="#ffe0a0"/>
    <path d="M0 ${height} L0 ${height * 0.78} Q ${width / 2} ${height * 0.7} ${width} ${height * 0.8} L${width} ${height} Z" fill="#2a1630"/>
  </svg>`;
  let img = sharp(Buffer.from(svg));
  if (orientation) img = img.withMetadata({ orientation });
  if (format === "jpeg") return img.jpeg({ quality: 92 }).toBuffer();
  if (format === "webp") return img.webp({ quality: 92 }).toBuffer();
  return img.png().toBuffer();
}
