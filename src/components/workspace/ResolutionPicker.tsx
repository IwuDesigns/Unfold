"use client";

import { useEffect, useMemo, useState } from "react";
import type { DetectedScreen } from "@/lib/client/detectScreen";
import { DEVICES, type Device } from "@/lib/shared/devices";
import { aspectLabel, CUSTOM_LIMITS, RESOLUTION_PRESETS, validateResolution } from "@/lib/shared/resolutions";
import { CheckIcon } from "../icons";

export type ResolutionValue = { presetId: string; width: number; height: number; label: string };

type Tab = "popular" | "devices" | "custom";

export function initialResolution(detected: DetectedScreen | null): ResolutionValue {
  if (detected) return { presetId: "detected", width: detected.width, height: detected.height, label: "Your screen" };
  const p = RESOLUTION_PRESETS[0];
  return { presetId: p.id, width: p.width, height: p.height, label: p.label };
}

function MonitorIcon({ w, h, active }: { w: number; h: number; active: boolean }) {
  const ratio = Math.min(2.6, w / h);
  const bw = 30;
  const bh = Math.max(9, bw / ratio);
  return (
    <svg width="34" height="28" viewBox="0 0 34 28" aria-hidden className="shrink-0">
      <rect
        x={(34 - bw) / 2}
        y={(22 - bh) / 2}
        width={bw}
        height={bh}
        rx="2"
        fill={active ? "rgb(230 211 179 / 0.18)" : "rgb(255 255 255 / 0.04)"}
        stroke={active ? "#e6d3b3" : "rgb(255 255 255 / 0.35)"}
        strokeWidth="1.3"
      />
      <path d="M13 25h8M17 22v3" stroke={active ? "#e6d3b3" : "rgb(255 255 255 / 0.35)"} strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function ResolutionPicker({
  value,
  onChange,
  detected,
  disabled,
}: {
  value: ResolutionValue;
  onChange: (v: ResolutionValue) => void;
  detected: DetectedScreen | null;
  disabled?: boolean;
}) {
  const [tab, setTab] = useState<Tab>(
    value.presetId.startsWith("device:") ? "devices" : value.presetId === "custom" ? "custom" : "popular",
  );
  const [query, setQuery] = useState("");
  const [w, setW] = useState(String(value.width));
  const [h, setH] = useState(String(value.height));
  const [err, setErr] = useState<string | null>(null);
  const isCustom = value.presetId === "custom";

  useEffect(() => {
    if (!isCustom) {
      setW(String(value.width));
      setH(String(value.height));
      setErr(null);
    }
  }, [isCustom, value.width, value.height]);

  const commitCustom = (ws: string, hs: string) => {
    const nw = Number(ws);
    const nh = Number(hs);
    const e = validateResolution(nw, nh);
    setErr(ws && hs ? e : null);
    if (!e) onChange({ presetId: "custom", width: nw, height: nh, label: "Custom" });
  };

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? DEVICES.filter((d) => `${d.name} ${d.group} ${d.width}x${d.height} ${d.width}×${d.height}`.toLowerCase().includes(q))
      : DEVICES;
    const map = new Map<string, Device[]>();
    for (const d of list) map.set(d.group, [...(map.get(d.group) ?? []), d]);
    return [...map.entries()];
  }, [query]);

  const detectedActive = value.presetId === "detected";

  return (
    <div>
      {/* Auto-detected screen */}
      {detected ? (
        <button
          type="button"
          role="radio"
          aria-checked={detectedActive}
          disabled={disabled}
          onClick={() => onChange({ presetId: "detected", width: detected.width, height: detected.height, label: "Your screen" })}
          className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all duration-300 ease-out-expo enabled:active:scale-[0.99] ${
            detectedActive ? "border-glow/50 bg-glow/[0.07]" : "border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]"
          }`}
        >
          <MonitorIcon w={detected.width} h={detected.height} active={detectedActive} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-[14px] font-medium text-mist-100">
              This computer&apos;s screen
              <span className="rounded-full bg-ok/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ok">Detected</span>
            </span>
            <span className="mt-0.5 block font-mono text-[11.5px] text-mist-500">
              {detected.width} × {detected.height} · {aspectLabel(detected.width, detected.height)}
              {detected.match && <span className="text-mist-600"> · {detected.match}</span>}
            </span>
          </span>
          {detectedActive && <CheckIcon className="shrink-0 text-glow" />}
        </button>
      ) : (
        <p className="rounded-2xl border border-white/[0.06] bg-white/[0.015] px-4 py-3 text-[12.5px] leading-relaxed text-mist-500">
          We couldn&apos;t detect a computer screen here — you may be on a phone. Pick the computer you&apos;ll use the
          wallpaper on below.
        </p>
      )}

      <p className="mb-2.5 mt-5 text-[11.5px] text-mist-500">{detected ? "Making it for a different screen?" : "Choose your screen"}</p>

      {/* Tabs */}
      <div role="tablist" aria-label="Ways to choose a resolution" className="grid grid-cols-3 rounded-full border border-white/[0.08] bg-white/[0.02] p-1">
        {(
          [
            ["popular", "Popular"],
            ["devices", "My device"],
            ["custom", "Exact size"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-full py-1.5 text-[12px] transition-all duration-300 ${tab === id ? "bg-white/[0.09] text-mist-100" : "text-mist-500 hover:text-mist-300"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3">
        {tab === "popular" && (
          <div role="radiogroup" aria-label="Popular resolutions" className="space-y-1.5 animate-fade">
            {RESOLUTION_PRESETS.map((p) => {
              const active = value.presetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  onClick={() => onChange({ presetId: p.id, width: p.width, height: p.height, label: p.label })}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-300 ease-out-expo enabled:active:scale-[0.99] ${
                    active ? "border-glow/50 bg-glow/[0.07]" : "border-transparent hover:border-white/10 hover:bg-white/[0.03]"
                  }`}
                >
                  <MonitorIcon w={p.width} h={p.height} active={active} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[13px] ${active ? "text-mist-100" : "text-mist-300"}`}>{p.hint}</span>
                    <span className="block font-mono text-[11px] text-mist-600">
                      {p.label} · {p.width}×{p.height} · {aspectLabel(p.width, p.height)}
                    </span>
                  </span>
                  {active && <CheckIcon className="shrink-0 text-glow" width={16} height={16} />}
                </button>
              );
            })}
          </div>
        )}

        {tab === "devices" && (
          <div className="animate-fade">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search — e.g. MacBook Air, Surface, 27″"
              aria-label="Search devices"
              className="w-full rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 text-[13px] text-mist-100 outline-none placeholder:text-mist-600 focus:border-glow/50"
            />
            <div role="radiogroup" aria-label="Devices" className="mt-2 max-h-[300px] overflow-y-auto pr-1 [scrollbar-width:thin]">
              {groups.length === 0 && (
                <p className="px-1 py-4 text-[12.5px] text-mist-500">
                  No match. Try &ldquo;Exact size&rdquo; — it shows how to find your screen size.
                </p>
              )}
              {groups.map(([group, list]) => (
                <div key={group} className="mt-2">
                  <p className="px-1 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-mist-600">{group}</p>
                  {list.map((d) => {
                    const id = `device:${d.id}`;
                    const active = value.presetId === id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => onChange({ presetId: id, width: d.width, height: d.height, label: d.name })}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          active ? "bg-glow/[0.09] text-mist-100" : "text-mist-300 hover:bg-white/[0.04]"
                        }`}
                      >
                        <span className="text-[13px]">{d.name}</span>
                        <span className="flex items-center gap-2 font-mono text-[11px] text-mist-500">
                          {d.width}×{d.height}
                          {active && <CheckIcon className="text-glow" width={14} height={14} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "custom" && (
          <div className="animate-fade">
            <div className="flex items-center gap-2">
              {[
                { label: "Width", val: w, set: setW, first: true, other: h },
                { label: "Height", val: h, set: setH, first: false, other: w },
              ].map((f) => (
                <label key={f.label} className="flex flex-1 items-center gap-2 rounded-xl border border-white/10 bg-ink-900 px-3 py-2.5 focus-within:border-glow/50">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-mist-600">{f.label}</span>
                  <input
                    inputMode="numeric"
                    value={f.val}
                    disabled={disabled}
                    aria-label={`${f.label} in pixels`}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                      f.set(v);
                      if (f.first) commitCustom(v, f.other);
                      else commitCustom(f.other, v);
                    }}
                    className="w-full bg-transparent text-right font-mono text-sm text-mist-100 outline-none"
                  />
                </label>
              ))}
            </div>
            {err && <p className="mt-2 text-xs text-danger">{err}</p>}
            {!isCustom && !err && <p className="mt-2 text-[11.5px] text-mist-600">Type a size to use it.</p>}
            <details className="group mt-3 rounded-xl border border-white/[0.06] bg-white/[0.015] px-3.5 py-2.5 text-[12.5px] text-mist-500">
              <summary className="cursor-pointer list-none text-mist-300 marker:hidden">
                <span className="mr-1.5 inline-block transition-transform group-open:rotate-90">›</span>How do I find my screen size?
              </summary>
              <div className="mt-2.5 space-y-2 leading-relaxed">
                <p>
                  <span className="text-mist-300">Windows:</span> right-click the desktop → <em>Display settings</em> → look at{" "}
                  <em>Display resolution</em> (the one marked &ldquo;Recommended&rdquo;).
                </p>
                <p>
                  <span className="text-mist-300">Mac:</span> Apple menu → <em>About This Mac</em> → <em>More Info</em> → scroll to{" "}
                  <em>Displays</em>. Use the numbers shown next to the display name.
                </p>
                <p className="text-mist-600">
                  Allowed: {CUSTOM_LIMITS.minWidth}–{CUSTOM_LIMITS.maxWidth} × {CUSTOM_LIMITS.minHeight}–{CUSTOM_LIMITS.maxHeight} px.
                </p>
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
