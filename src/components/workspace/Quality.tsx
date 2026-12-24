"use client";

import { AI_UPSCALE_ON, ENHANCE_INFO, ENHANCE_MIN, GRADE_INFO, gradeFor, type Enhance, type Grade } from "@/lib/shared/quality";

const TONE: Record<"ok" | "warn" | "bad", string> = {
  ok: "bg-ok/10 text-ok",
  warn: "bg-glow/10 text-glow",
  bad: "bg-danger/10 text-danger",
};

export function GradeBadge({ grade }: { grade: Grade }) {
  const g = GRADE_INFO[grade];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${TONE[g.tone]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {g.label}
    </span>
  );
}

/** Five-step meter: how much of the screen's detail comes from real pixels. */
function Meter({ grade }: { grade: Grade }) {
  const order: Grade[] = ["low", "soft", "good", "sharp", "crisp"];
  const n = order.indexOf(grade) + 1;
  const tone = GRADE_INFO[grade].tone;
  const fill = tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-glow" : "bg-danger";
  return (
    <div className="flex gap-1" aria-hidden>
      {order.map((_, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i < n ? fill : "bg-white/[0.08]"}`} />
      ))}
    </div>
  );
}

export function QualityPanel({
  enlarge,
  srcW,
  srcH,
  width,
  height,
  enhance,
  onEnhance,
  disabled,
}: {
  enlarge: number;
  srcW: number;
  srcH: number;
  width: number;
  height: number;
  enhance: Enhance;
  onEnhance: (e: Enhance) => void;
  disabled?: boolean;
}) {
  const grade = gradeFor(enlarge);
  const needed = enlarge > ENHANCE_MIN;
  const opts: { id: Enhance; off: boolean }[] = [
    { id: "off", off: false },
    { id: "sharpen", off: false },
    ...(AI_UPSCALE_ON ? [{ id: "ai" as const, off: false }] : []),
  ];

  return (
    <div className="space-y-4 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-mist-100">Image quality</span>
        <GradeBadge grade={grade} />
      </div>
      <Meter grade={grade} />
      <p className="text-[12.5px] leading-relaxed text-mist-500">
        {GRADE_INFO[grade].text}{" "}
        <span className="font-mono text-[11px] text-mist-600">
          {srcW} × {srcH} → {width} × {height}
          {needed ? ` · enlarged ${enlarge.toFixed(2)}×` : ""}
        </span>
      </p>

      <div>
        <span className="flex items-center justify-between text-[12px] text-mist-500">
          <span>Enhance detail</span>
          {!needed && <span className="font-mono text-[10px] uppercase tracking-wider text-ok">Not needed</span>}
        </span>
        <div role="radiogroup" aria-label="Enhance detail" className={`mt-1.5 grid ${opts.length === 3 ? "grid-cols-3" : "grid-cols-2"} gap-1 rounded-full border border-white/10 bg-ink-900 p-1`}>
          {opts.map((o) => {
            const active = (needed ? enhance : "off") === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled || !needed || o.off}
                onClick={() => onEnhance(o.id)}
                className={`rounded-full px-2 py-1.5 text-[12.5px] transition-colors disabled:cursor-not-allowed ${
                  active ? "bg-mist-100 text-ink-950" : "text-mist-300 enabled:hover:bg-white/[0.05] disabled:text-mist-600"
                }`}
              >
                {ENHANCE_INFO[o.id].label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-mist-600">
          {needed
            ? ENHANCE_INFO[enhance].text
            : "Your image already has enough pixels for this screen, so it will be downscaled with full detail."}
        </p>
      </div>
    </div>
  );
}
