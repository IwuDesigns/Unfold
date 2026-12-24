"use client";

import { useElementSize } from "./useElementSize";

/** Desktop-shaped frame showing a rendered Smart Scale preview. */
export function ScalePreview({
  src,
  fallbackSrc,
  targetW,
  targetH,
  loading,
  error,
}: {
  src: string | null;
  fallbackSrc: string;
  targetW: number;
  targetH: number;
  loading: boolean;
  error: string | null;
}) {
  const [boxRef, box] = useElementSize<HTMLDivElement>();
  const f = box.width && box.height ? Math.min(box.width / targetW, box.height / targetH) : 0;
  return (
    <div ref={boxRef} className="relative grid h-full w-full place-items-center">
      {f > 0 && (
        <div
          className="relative overflow-hidden rounded-[10px] border border-white/10 bg-ink-900 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]"
          style={{ width: targetW * f, height: targetH * f }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fallbackSrc} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-2xl" />
          {src && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt="Preview of your Smart Scaled desktop wallpaper"
              className={`absolute inset-0 h-full w-full object-fill transition-opacity duration-300 ${loading ? "opacity-60" : "opacity-100"}`}
            />
          )}
          {loading && !src && (
            <div className="absolute inset-0 grid place-items-center">
              <span className="rounded-full border border-white/10 bg-ink-900/80 px-4 py-2 text-xs text-mist-300">Rendering preview…</span>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 grid place-items-center p-6 text-center">
              <span className="max-w-[420px] rounded-xl border border-danger/20 bg-ink-900/90 px-4 py-3 text-[12.5px] text-danger">{error}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
