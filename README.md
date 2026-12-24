# Unfold — phone wallpaper → desktop wallpaper

**Live site: https://unfold-ruddy.vercel.app**

Upload a phone wallpaper or photo, pick your screen, and download a desktop wallpaper at **exactly** that size. The **whole** image is always kept: nothing is cropped. **Everything is free**: there are no API keys, no paid services and no accounts. The only cost is hosting the site.

| Method | What it does | Where it runs |
| --- | --- | --- |
| **AI Fill** | U²-Net-p finds the main subject, which is never copied. Then one of three ways (`ai/recreate.ts`): a **plain background** (dark studio, stars, dots, paper) carries on in the same light, with its own texture pieced together from real parts of it (`plain.ts`, `texture.ts`); **flat art** such as posters gets its own paper with its own complete shapes laid out evenly (`flat.ts`, LaMa finishes shapes hidden by lettering); **scenes** repeat a strip of the edge, every other copy flipped, with real background where the subject was. Where the picture's edge cuts the subject off, it fades into the background so no line shows. Scene copies can look mirrored. | Server (ONNX Runtime, CPU) |
| **Smart Scale** | Content-aware scaling (seam insertion with forward energy and edge-density protection) for photos close to the screen's shape. It fills the screen by widening only low-detail areas, with nothing added and nothing cut off. It is chosen automatically when the shape change is ≤ 1.8×. | Server (Sharp) |
| **Ambient Extend** | Continues the image's colours, light and horizon to the edges, using smoothed edge rows, a short mirrored texture bleed and grain. Instant, with no download. | Server (Sharp) |

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Sharp, ONNX Runtime (Node).

## Run it

```bash
npm install      # also downloads the free LaMa model (93 MB) into models/ — once
npm run dev      # http://localhost:3000
```

Nothing needs configuring. Visitors download nothing; all processing happens on the server.

## The free AI (on the server)

| Model | Used for | Size | Where it lives |
| --- | --- | --- | --- |
| LaMa inpainting, OpenCV's int8 export ([opencv/inpainting_lama](https://huggingface.co/opencv/inpainting_lama)) | AI Fill | 92.6 MB | `models/lama.onnx`, fetched by `scripts/fetch-models.mjs` on install (or on first use); not committed |
| U²-Net-p subject finder (Apache-2.0, from [rembg](https://github.com/danielgatis/rembg)) | AI Fill | 4.6 MB | `models/u2net/` (committed) |
| Real-ESRGAN General x4v3 (from Qualcomm AI Hub) | AI upscale | 5 MB | `models/esrgan/` (committed) |

**Hosting on Vercel (free plan).** Works as is: `npx vercel deploy --prod`. `next.config.ts` packs the models into the convert function (about 175 MB of the 250 MB allowed), and nothing is stored between requests.

- **Limits there:** 2 GB of memory, one processor and 5 minutes per conversion. So AI upscale is off (Sharpen stays) and AI Fill stops at 5K. Set `NEXT_PUBLIC_AI_UPSCALE=on` on a bigger plan.
- **Monthly allowance:** 4 processor-hours. A conversion used 8–65 processor-seconds on an M3 Pro and will use more on Vercel. When the allowance runs out, Vercel pauses the site for up to 30 days.

**Any other server.** 2 GB of memory is the minimum and 4 GB is comfortable; 8K needs about 2.7 GB.

- **Background thread:** AI Fill, AI upscale and Smart Scale run on a separate thread (`src/lib/server/ai/worker.ts`, bundled to `.ai-worker/worker.mjs` by `npm run build`), so the site stays responsive while they work.
- **Queue:** AI jobs use every core, so they run one at a time, and visitors see their place in line. `AI_CONCURRENCY` raises the limit, and `AI_THREADS` caps the threads per job.
- **Skipping the model download:** set `SKIP_MODEL_DOWNLOAD=1` to skip it during install, for example in CI. The server then fetches the model on the first AI Fill.

## How the pipeline works

```
upload ─► validate & normalise (Sharp: decode check, EXIF rotate, sRGB, strip metadata)
       ─► kept in memory for this one request; nothing is stored

AI Fill:       find subject (U²-Net-p) ─► plain background / flat art / scene ─► draw the sides at
               W×H from the original's own pixels ─► fade a cut-off subject at the picture's edge
Smart Scale:   seam insertion on a small copy ─► smooth column map applied at full resolution
Ambient:       smoothed edge continuation + texture bleed + grain ─► composite original

─► size assertion (output must equal W×H) ─► lossless PNG master
─► download as PNG, or JPEG (q95, 4:4:4 chroma, mozjpeg)
```

## Project layout

```
src/
  app/                     Next.js routes
    api/upload             POST image → is it usable, and its size (nothing stored)
    api/convert            POST image + settings → NDJSON progress, then the PNG and JPEG
    api/preview            POST → small JPEG of the real result (Ambient / Smart Scale)
  lib/
    shared/                Pure TS shared by client & server (resolutions, geometry, types)
    server/                Image processing, no UI code
      validate.ts          upload validation & normalisation
      ambientExtend.ts     local no-AI edge extension
      composite.ts         lays the full-res original over any extended background
      aiExtend.ts          final composite for AI Fill
      smartScale.ts        content-aware scaling
      enhance.ts           Sharpen / AI upscale enhancement
      ai/                  free AI: model loading + queue, side rebuilding, Real-ESRGAN tiling
      convert.ts           orchestration & stage events
    client/api.ts          fetch helpers + NDJSON reader
  components/              Landing page, workspace, editors, results
scripts/
  test-processing.ts       Sharp pipeline tests (6 sources × 8 resolutions)
  test-api.mjs             end-to-end API tests against a running server
```

## Live preview

The workspace shows a small render of the real result, about 1000 px wide, from `POST /api/preview`. The render is not stored, and it updates as you change the screen, the position, or flip and rotate. For Smart Scale and Ambient Extend this is exactly what you will get. AI Fill takes tens of seconds, so its preview shows the instant fill under striped sides.

## Quality & enhancement

Before you convert, step 04 rates the result from **Crisp** down to **Low detail**. The rating depends on how much your original's pixels have to be enlarged to fill the chosen screen with the chosen method. An enlargement of 1× or less means full detail. The rating is never inflated by enhancement.

**Enhance detail** applies when the original has to be enlarged by more than 1.05×. The original is scaled to its final size first, so every method works on the enhanced pixels.

- **Sharpen** (the default, local): a Lanczos resize followed by an unsharp mask that scales with the enlargement. It sharpens edges and stays gentle on flat areas, so noise and JPEG blocks aren't boosted.
- **AI upscale** (free, on the server): Real-ESRGAN 4× tile by tile, with each tile resampled straight to the needed size, so the 4× image never sits in memory. Originals over 3 MP fall back to Sharpen, and the result page says so.

The results page shows the resolution, how much the original was enlarged, the enhancement used, and the exact size of each download. PNG is lossless. JPEG is quality 95 with 4:4:4 chroma and mozjpeg.

## Flip & rotate

The toolbar above the preview flips horizontally or vertically and rotates left or right. The preview applies these on a canvas, and the server applies the same transforms before converting.

## Choosing a screen size

People rarely know their resolution, so the picker offers four routes:

1. **Auto-detect.** `screen.width/height × devicePixelRatio` gives this computer's native resolution, snapped to a known device or preset within 4% to absorb browser zoom. It's skipped on phones and tablets, since the wallpaper is for a computer.
2. **Popular.** The presets are described in plain language ("Most laptops & 24″ monitors", "27″ monitors"…).
3. **My device.** A searchable list of ~25 Macs, Windows laptops, Surfaces, monitors and TVs ([src/lib/shared/devices.ts](src/lib/shared/devices.ts)).
4. **Exact size**, with step-by-step instructions for finding it on Windows and macOS.

## Tests

```bash
npm run test:processing                         # no server needed
BASE_URL=http://localhost:3000 npm run test:api # with `npm run dev` running
```

`test:processing` covers phone sizes from 720×1600 to 1440×3200, 4:3 and square photos, and a panorama, against Full HD, QHD, 4K, Ultrawide, 5K, 2560×1080, 1366×768 and 5120×1440. It checks:

- exact output size;
- that the whole original stays inside the canvas with its aspect intact;
- Smart Scale corners;
- AI Fill geometry and compositing;
- exact tiling of the upscaler.

The AI models are replaced by stand-ins there. `test:api` runs the real models through the server.

## Limits

- Pictures over 4.2 MB are sent as a full-size, high-quality JPEG, because Vercel refuses bigger requests.
- Uploads: PNG, JPG, WebP or HEIC (turned into a JPEG in the browser: Safari does it itself, others load [libheif](https://github.com/strukturag/libheif), LGPL-3.0, about 0.7 MB, only when needed), ≤ 25 MB, ≥ 300 px per side, ≤ 120 MP; animated images are rejected.
- Custom resolutions: 640–7680 × 360–4320, landscape.
