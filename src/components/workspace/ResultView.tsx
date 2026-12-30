"use client";

import { useState } from "react";
import type { Result } from "@/lib/client/api";
import { canShareImages, cannotSave, isApplePhone, isInApp, shareImage } from "@/lib/client/save";
import { ENHANCE_INFO, GRADE_INFO, gradeFor } from "@/lib/shared/quality";
import { GradeBadge } from "./Quality";
import { aspectLabel } from "@/lib/shared/resolutions";
import type { SourceInfo } from "@/lib/shared/types";
import { SaveHelp } from "./SaveHelp";
import { BackIcon, CheckIcon, DownloadIcon, ExpandIcon, RefreshIcon } from "../icons";

function formatBytes(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

export function ResultView({
  previewSrc,
  source,
  result,
  onAdjust,
  onNew,
}: {
  previewSrc: string;
  source: SourceInfo;
  result: Result;
  onAdjust: () => void;
  onNew: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [verified, setVerified] = useState<boolean | null>(null);
  const url = result.png;
  const fileName = `unfold-wallpaper-${result.width}x${result.height}`;
  const grade = gradeFor(result.upscale);
  const enhanced = result.enhance !== "off";
  const [help, setHelp] = useState(false);

  /** A plain download where that works; the share sheet or other ways to save where it doesn't. */
  const save = async (e: React.MouseEvent, kind: "png" | "jpg") => {
    if (cannotSave()) {
      e.preventDefault();
      setHelp(true);
    } else if ((isApplePhone() || isInApp()) && canShareImages()) {
      e.preventDefault(); // iPhones: "Save Image" puts it in Photos, a download hides it in Files
      if (!(await shareImage(kind === "png" ? result.pngFile : result.jpgFile, `${fileName}.${kind}`))) setHelp(true);
    }
  };

  return (
    <div className="mx-auto max-w-[1320px] px-5 pb-24 pt-10 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-6 animate-rise">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-mist-600">
            {result.method === "ai" ? "AI Fill" : result.method === "smart" ? "Smart Scale" : "Ambient Extend"} · Whole image kept
          </p>
          <h1 className="mt-3 font-display text-[clamp(36px,4.4vw,56px)] leading-none tracking-[-0.015em]">
            Your desktop <em className="italic text-glow">wallpaper.</em>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onAdjust}
            className="inline-flex items-center gap-2 rounded-full border border-white/12 px-4 py-2.5 text-sm text-mist-100 transition-all hover:border-white/25 hover:bg-white/[0.04] active:scale-[0.97]"
          >
            <BackIcon width={16} height={16} /> Change screen or position
          </button>
          <button
            type="button"
            onClick={onNew}
            className="inline-flex items-center gap-2 rounded-full border border-white/12 px-4 py-2.5 text-sm text-mist-100 transition-all hover:border-white/25 hover:bg-white/[0.04] active:scale-[0.97]"
          >
            <RefreshIcon width={16} height={16} /> New wallpaper
          </button>
        </div>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
        {/* desktop */}
        <figure className="animate-rise [animation-delay:80ms]">
          <div
            className="relative overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-[0_60px_120px_-50px_rgb(0_0_0/0.9)]"
            style={{ aspectRatio: `${result.width} / ${result.height}` }}
          >
            {!loaded && (
              <div
                className="absolute inset-0 animate-shimmer"
                style={{ backgroundImage: "linear-gradient(90deg, transparent, rgb(255 255 255 / 0.04), transparent)", backgroundSize: "200% 100%" }}
              />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={`Converted desktop wallpaper, ${result.width} by ${result.height} pixels`}
              className={`h-full w-full object-cover transition-opacity duration-700 ${loaded ? "opacity-100" : "opacity-0"}`}
              onLoad={(e) => {
                setLoaded(true);
                const img = e.currentTarget;
                setVerified(img.naturalWidth === result.width && img.naturalHeight === result.height);
              }}
            />
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1.5 text-xs text-white/90 backdrop-blur-md transition-colors hover:bg-black/70"
            >
              <ExpandIcon width={13} height={13} /> Full size
            </a>
          </div>
          <figcaption className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11px] uppercase tracking-[0.14em] text-mist-500">
            <span className="text-mist-100">
              {result.width} × {result.height}
            </span>
            <span>{aspectLabel(result.width, result.height)}</span>
            <span>PNG · {formatBytes(result.bytes)}</span>
            {verified === true && (
              <span className="inline-flex items-center gap-1 text-ok">
                <CheckIcon width={12} height={12} /> Exact size verified
              </span>
            )}
            {verified === false && <span className="text-danger">Size mismatch — please regenerate</span>}
          </figcaption>
          {result.enhanceNote && <p className="mt-3 max-w-[640px] text-xs leading-relaxed text-glow/90">{result.enhanceNote}</p>}
        </figure>

        {/* side: original + downloads */}
        <aside className="flex flex-col gap-6 animate-rise [animation-delay:160ms] lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist-600">Original</p>
            <div className="mx-auto mt-4 w-[110px]">
              <div className="overflow-hidden rounded-[16px] border border-white/15" style={{ aspectRatio: `${source.width} / ${source.height}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewSrc} alt="Original phone wallpaper" className="h-full w-full object-cover" />
              </div>
            </div>
            <p className="mt-4 text-center font-mono text-[11px] text-mist-500">
              {source.width} × {source.height} · {aspectLabel(source.width, source.height)}
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist-600">Quality</p>
              <GradeBadge grade={grade} />
            </div>
            <dl className="mt-4 space-y-2.5 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-mist-500">Resolution</dt>
                <dd className="font-mono text-mist-100">
                  {result.width} × {result.height}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-mist-500">Original enlarged</dt>
                <dd className="font-mono text-mist-100">{result.upscale <= 1 ? "No (full detail)" : `${result.upscale.toFixed(2)}×`}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-mist-500">Enhancement</dt>
                <dd className="text-mist-100">{enhanced ? ENHANCE_INFO[result.enhance].label : "None"}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[12px] leading-relaxed text-mist-600">
              {GRADE_INFO[grade].text}
              {result.enhance === "ai" && " AI upscaling rebuilt fine detail before scaling."}
              {result.enhance === "sharpen" && " Edges were sharpened to make up for the enlargement."}
              {grade !== "crisp" && grade !== "sharp" && " For a crisper result, start from a larger image or choose a lower resolution."}
            </p>
          </div>

          <div className="order-first space-y-2 lg:order-none">
            <a
              href={result.png}
              download={`${fileName}.png`}
              onClick={(e) => save(e, "png")}
              className="group flex w-full items-center justify-center gap-2 rounded-full bg-mist-100 px-5 py-3.5 text-[15px] font-medium text-ink-950 transition-all hover:bg-white active:scale-[0.98]"
            >
              <DownloadIcon className="transition-transform duration-300 group-hover:translate-y-0.5" />
              <span className="flex flex-col items-start leading-tight">
                <span>Download PNG</span>
                <span className="text-[11px] font-normal text-ink-950/60">Best quality · lossless · {formatBytes(result.bytes)}</span>
              </span>
            </a>
            <a
              href={result.jpg}
              download={`${fileName}.jpg`}
              onClick={(e) => save(e, "jpg")}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-white/12 px-5 py-3 text-sm text-mist-100 transition-all hover:border-white/25 hover:bg-white/[0.04] active:scale-[0.98]"
            >
              <span className="flex flex-col items-start leading-tight">
                <span>Download JPEG</span>
                <span className="text-[11px] text-mist-500">
                  Quality 95 · full colour · {formatBytes(result.jpgBytes)}
                </span>
              </span>
            </a>
            <button
              type="button"
              onClick={() => setHelp(true)}
              className="flex min-h-11 w-full items-center justify-center text-[13px] text-mist-500 underline decoration-white/20 underline-offset-4 transition-colors hover:text-mist-100"
            >
              Not saving? Try another way
            </button>
            <p className="text-center text-[11px] leading-relaxed text-mist-600">
              Both are exactly {result.width} × {result.height}. PNG keeps every pixel exactly; JPEG looks the same on screen
              in a smaller file. Nothing is kept on the server, so download it before you leave this page.
            </p>
          </div>
        </aside>
      </div>
      {help && (
        <SaveHelp
          src={result.jpg}
          alt={`Your wallpaper, ${result.width} by ${result.height} pixels`}
          onShare={() => shareImage(result.jpgFile, `${fileName}.jpg`)}
          onClose={() => setHelp(false)}
        />
      )}
    </div>
  );
}
