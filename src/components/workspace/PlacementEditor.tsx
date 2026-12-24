"use client";

import { useRef, useState } from "react";
import { layoutPlacement } from "@/lib/shared/geometry";
import type { Placement } from "@/lib/shared/types";
import { useElementSize } from "./useElementSize";

type Props = {
  src: string;
  srcW: number;
  srcH: number;
  targetW: number;
  targetH: number;
  placement: Placement;
  onChange: (p: Placement) => void;
  /** Rendered preview of the full result; replaces the placeholder fill. */
  backgroundSrc?: string | null;
  /** True while the preview is older than the current settings. */
  stale?: boolean;
  /** Overlay stripes (used for AI, whose real fill can't be previewed). */
  hatch?: boolean;
};

/**
 * Desktop-shaped canvas showing where the whole, untouched original will sit
 * and which area will be extended. Drag the original to reposition.
 */
export function PlacementEditor({ src, srcW, srcH, targetW, targetH, placement, onChange, backgroundSrc, stale, hatch = true }: Props) {
  const [boxRef, box] = useElementSize<HTMLDivElement>();
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const f = box.width && box.height ? Math.min(box.width / targetW, box.height / targetH) : 0;
  const frameW = targetW * f;
  const frameH = targetH * f;
  const L = layoutPlacement(srcW, srcH, targetW, targetH, placement);
  const freeX = (targetW - L.width) * f;
  const freeY = (targetH - L.height) * f;
  // The rendered preview already contains the original; draw it ourselves
  // only for AI, while dragging, or while the preview is out of date.
  const showOriginal = hatch || !backgroundSrc || dragging || !!stale;

  return (
    <div ref={boxRef} className="relative grid h-full w-full place-items-center">
      {f > 0 && (
        <div
          className="relative overflow-hidden rounded-[10px] border border-white/10 bg-ink-900 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)]"
          style={{ width: frameW, height: frameH }}
        >
          {/* palette hint shown until the rendered preview arrives */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-2xl" />
          {backgroundSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={backgroundSrc}
              alt="Preview of your desktop wallpaper"
              className={`absolute inset-0 h-full w-full object-fill transition-opacity duration-300 ${stale || dragging ? "opacity-60" : "opacity-100"}`}
            />
          )}
          {(hatch || !backgroundSrc) && <div className="hatch absolute inset-0" />}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Original wallpaper position. Drag or use arrow keys."
            aria-valuetext={`Horizontal ${Math.round(placement.x * 100)}%, vertical ${Math.round(placement.y * 100)}%`}
            className={`group absolute cursor-grab touch-none outline-none transition-shadow active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-glow ${
              showOriginal ? "ring-1 ring-white/70" : "ring-1 ring-transparent hover:ring-white/40"
            }`}
            style={{
              left: L.left * f,
              top: L.top * f,
              width: L.width * f,
              height: L.height * f,
              boxShadow: showOriginal && hatch ? "0 0 40px rgb(0 0 0 / 0.45)" : undefined,
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, px: placement.x, py: placement.y };
              setDragging(true);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              onChange({
                ...placement,
                x: freeX > 0 ? Math.min(1, Math.max(0, d.px + (e.clientX - d.x) / freeX)) : 0.5,
                y: freeY > 0 ? Math.min(1, Math.max(0, d.py + (e.clientY - d.y) / freeY)) : 0.5,
              });
            }}
            onPointerUp={() => {
              drag.current = null;
              setDragging(false);
            }}
            onPointerCancel={() => {
              drag.current = null;
              setDragging(false);
            }}
            onKeyDown={(e) => {
              const s = e.shiftKey ? 0.1 : 0.02;
              const k: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
              if (k[e.key]) {
                e.preventDefault();
                onChange({
                  ...placement,
                  x: Math.min(1, Math.max(0, placement.x + k[e.key][0])),
                  y: Math.min(1, Math.max(0, placement.y + k[e.key][1])),
                });
              }
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt="Your original wallpaper, placed on the desktop canvas"
              draggable={false}
              className={`h-full w-full select-none object-fill ${showOriginal ? "opacity-100" : "opacity-0"}`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
