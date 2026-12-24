"use client";

import { useEffect, useState } from "react";
import type { ConversionMethod, ConvertStage } from "@/lib/shared/types";
import { SMART_SCALE_MAX } from "@/lib/shared/geometry";
import { CheckIcon, ExtendIcon, ScaleIcon, SparkIcon } from "../icons";

export function Section({ step, title, aside, children }: { step: string; title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-t border-white/[0.06] px-6 py-6 first:border-t-0">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="flex items-baseline gap-3 text-[13px] font-medium text-mist-100">
          <span className="font-mono text-[10px] text-mist-600">{step}</span>
          {title}
        </h2>
        {aside && <span className="font-mono text-[11px] text-mist-500">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

export function MethodPicker({
  value,
  onChange,
  stretch,
  disabled,
}: {
  value: ConversionMethod;
  onChange: (m: ConversionMethod) => void;
  /** How much the image's shape must change to fit the screen (≥ 1). */
  stretch: number;
  disabled?: boolean;
}) {
  const smartOff = stretch > SMART_SCALE_MAX + 1e-6;
  const opts: { id: ConversionMethod; icon: React.ReactNode; title: string; body: React.ReactNode; off: React.ReactNode | null; badge?: string }[] = [
    {
      id: "smart",
      icon: <ScaleIcon />,
      title: "Smart Scale",
      badge: "No added space",
      body:
        stretch > 1.5
          ? `Fills the whole screen by widening only plain areas (sky, sea, background) — subjects keep their shape. This is a big shape change (${stretch.toFixed(2)}×), so check the preview.`
          : "Fills the whole screen by widening only plain areas (sky, sea, background) — subjects keep their shape. Nothing added, nothing cut off.",
      off: smartOff ? (
        <>
          Your image is {stretch.toFixed(1)}× narrower than this screen. Smart Scale works up to {SMART_SCALE_MAX}× — beyond that it
          would visibly warp the picture. Best for regular photos; for tall phone wallpapers use AI Fill.
        </>
      ) : null,
    },
    {
      id: "ai",
      icon: <SparkIcon />,
      title: "AI Fill",
      badge: "Free",
      body: (
        <>
          Carries your image&apos;s own background on to both sides. Free AI finds the main subject first, so a person or
          lettering isn&apos;t copied. Usually takes under a minute.
        </>
      ),
      off: null,
    },
    {
      id: "ambient",
      icon: <ExtendIcon />,
      title: "Ambient Extend",
      body: "Fills the sides with your wallpaper's own colours, light and horizon. Instant, no AI. Best for skies, gradients and minimal art.",
      off: null,
    },
  ];
  return (
    <div role="radiogroup" aria-label="Conversion method" className="space-y-2">
      {opts.map((o) => {
        const active = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled || !!o.off}
            onClick={() => onChange(o.id)}
            className={`flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition-all duration-300 ease-out-expo enabled:active:scale-[0.99] ${
              active
                ? "border-glow/50 bg-glow/[0.06]"
                : o.off
                  ? "cursor-not-allowed border-white/[0.06] bg-transparent"
                  : "border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]"
            }`}
          >
            <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${active ? "bg-glow text-ink-950" : "bg-white/[0.05] text-mist-300"} ${o.off ? "opacity-40" : ""}`}>
              {o.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`flex flex-wrap items-center gap-2 text-[14px] font-medium ${o.off ? "text-mist-500" : "text-mist-100"}`}>
                {o.title}
                {o.off ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-mist-500">
                    Not for this image
                  </span>
                ) : (
                  o.badge && (
                    <span className="rounded-full bg-ok/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ok">{o.badge}</span>
                  )
                )}
              </span>
              <span className={`mt-1 block text-[12.5px] leading-relaxed ${o.off ? "text-mist-600" : "text-mist-500"}`}>{o.off ?? o.body}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <label className={`block ${disabled ? "opacity-40" : ""}`}>
      <span className="flex items-center justify-between text-[12px]">
        <span className="text-mist-500">{label}</span>
        <span className="font-mono text-mist-300">{format(value)}</span>
      </span>
      <input
        type="range"
        className="slider mt-1.5"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${fill}%` } as React.CSSProperties}
      />
    </label>
  );
}

const STAGE_ORDER: Record<ConversionMethod, ConvertStage[]> = {
  ai: ["preparing", "generating", "upscaling", "compositing", "encoding"],
  ambient: ["preparing", "extending", "encoding"],
  smart: ["preparing", "scaling", "encoding"],
};
const STAGE_LABEL: Record<ConvertStage, string> = {
  preparing: "Prepare",
  downloading: "AI model",
  enhancing: "Enhance",
  upscaling: "Detail",
  extending: "Extend",
  scaling: "Scale",
  generating: "Paint",
  compositing: "Compose",
  encoding: "Save",
};

export function ProgressPanel({
  method,
  stage,
  message,
  startedAt,
  onCancel,
  enhancing,
  order: orderProp,
  fraction,
}: {
  enhancing?: boolean;
  /** Explicit stage list for this conversion. */
  order?: ConvertStage[];
  /** 0..1 progress within the current stage, when known. */
  fraction?: number;
  method: ConversionMethod;
  stage: ConvertStage;
  message: string;
  startedAt: number;
  onCancel: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const base = STAGE_ORDER[method];
  const order = orderProp ?? (enhancing ? [base[0], "enhancing" as const, ...base.slice(1)] : base);
  const idx = order.indexOf(stage);
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));

  return (
    <div className="animate-rise" aria-live="polite">
      <div className="flex items-center justify-between">
        <p className="text-[13px] text-mist-100">{message}…</p>
        <span className="font-mono text-[11px] tabular-nums text-mist-500">
          {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
        </span>
      </div>
      <div className="mt-3 flex gap-1.5">
        {order.map((s, i) => (
          <div key={s} className="flex-1">
            <div className="relative h-[3px] overflow-hidden rounded-full bg-white/[0.08]">
              {i < idx && <div className="absolute inset-0 bg-glow" />}
              {i === idx && fraction !== undefined && (
                <div className="absolute inset-y-0 left-0 bg-glow transition-[width] duration-300" style={{ width: `${Math.round(fraction * 100)}%` }} />
              )}
              {i === idx && fraction === undefined && (
                <div
                  className="absolute inset-0 animate-shimmer"
                  style={{
                    backgroundImage: "linear-gradient(90deg, transparent, rgb(230 211 179 / 0.95), transparent)",
                    backgroundSize: "200% 100%",
                  }}
                />
              )}
            </div>
            <span className={`mt-2 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider ${i <= idx ? "text-mist-300" : "text-mist-600"}`}>
              {i < idx && <CheckIcon width={10} height={10} />}
              {STAGE_LABEL[s]}
            </span>
          </div>
        ))}
      </div>
      {(stage === "generating" || stage === "upscaling" || stage === "downloading") && (
        <p className="mt-4 text-[11.5px] leading-relaxed text-mist-600">
          The free AI is working on our server — nothing to download. Keep this tab open.
        </p>
      )}
      <button type="button" onClick={onCancel} className="mt-4 text-xs text-mist-500 underline decoration-white/20 underline-offset-4 hover:text-mist-100">
        Cancel
      </button>
    </div>
  );
}
