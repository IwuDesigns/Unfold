"use client";

import { useEffect, useRef } from "react";
import { canShareImages, isInApp } from "@/lib/client/save";
import { BrowserButtons } from "../OpenInBrowser";

/** Other ways to keep the picture, for browsers where the download button does nothing. */
export function SaveHelp({ src, alt, onShare, onClose }: { src: string; alt: string; onShare: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      aria-labelledby="save-help"
      className="m-auto max-h-[92dvh] w-[min(560px,calc(100vw-24px))] overflow-y-auto rounded-[28px] border border-white/10 bg-ink-900 p-0 text-mist-100 backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="p-5 sm:p-7">
        <h2 id="save-help" className="font-display text-[30px] leading-tight tracking-[-0.01em]">
          Save your wallpaper
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-mist-500">
          Press and hold the picture (or right-click it), then choose <span className="text-mist-100">Save image</span>.
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="mt-4 h-auto w-full rounded-xl border border-white/10 [-webkit-touch-callout:default]" />
        {canShareImages() && (
          <button
            type="button"
            onClick={onShare}
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-mist-100 px-5 text-sm font-medium text-ink-950 transition-all hover:bg-white active:scale-[0.98]"
          >
            Save or share
          </button>
        )}
        {isInApp() && (
          <div className="mt-5 border-t border-white/[0.07] pt-5 text-center">
            <p className="mb-3 text-sm leading-relaxed text-mist-500">
              Still not saving? You&apos;re in an app&apos;s built-in browser, and some block saving. Open Unfold in Chrome or
              Safari and make the wallpaper again there.
            </p>
            <BrowserButtons />
          </div>
        )}
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full text-sm text-mist-500 hover:text-mist-100"
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
