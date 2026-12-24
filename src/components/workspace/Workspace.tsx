"use client";

import { useEffect, useRef, useState } from "react";
import { convert, discardResult, fetchPreview, type Result } from "@/lib/client/api";
import { detectScreen } from "@/lib/client/detectScreen";
import { orientPreview } from "@/lib/client/orientPreview";
import { IDENTITY, isIdentity, orientedSize, rotateView, type Orientation } from "@/lib/shared/transform";
import { DEFAULT_PLACEMENT, layoutPlacement, shapeStretch, SMART_SCALE_MAX } from "@/lib/shared/geometry";
import { aspectLabel } from "@/lib/shared/resolutions";
import type { ConversionMethod, ConvertStage, Placement, SourceInfo } from "@/lib/shared/types";
import { ACCEPT_ATTR } from "../Dropzone";
import { ArrowIcon, CloseIcon, FlipHIcon, FlipVIcon, RefreshIcon, RotateLeftIcon, RotateRightIcon } from "../icons";
import { MethodPicker, ProgressPanel, Section, Slider } from "./Controls";
import { PlacementEditor } from "./PlacementEditor";
import { initialResolution, ResolutionPicker, type ResolutionValue } from "./ResolutionPicker";
import { ResultView } from "./ResultView";
import { ScalePreview } from "./ScalePreview";
import { QualityPanel } from "./Quality";
import { ENHANCE_MIN, enlargementFor, type Enhance } from "@/lib/shared/quality";

type Running = { stage: ConvertStage; message: string; startedAt: number; fraction?: number; order: ConvertStage[] };

type Props = {
  source: SourceInfo;
  /** The picture as sent for converting, and a small copy for previews. */
  send: Blob;
  small: Blob;
  previewSrc: string;
  fileName: string;
  onReplace: (file: File) => void;
  onRemove: () => void;
  replacing: boolean;
  replaceError: string | null;
};

export function Workspace({ source, send, small, previewSrc, fileName, onReplace, onRemove, replacing, replaceError }: Props) {
  const [detected] = useState(() => detectScreen());
  const [res, setRes] = useState<ResolutionValue>(() => initialResolution(detected));
  const [method, setMethod] = useState<ConversionMethod>("ambient");
  const [methodTouched, setMethodTouched] = useState(false);
  const [placement, setPlacement] = useState<Placement>(DEFAULT_PLACEMENT);
  const [running, setRunning] = useState<Running | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [view, setView] = useState<"edit" | "result">("edit");
  const abortRef = useRef<AbortController | null>(null);
  const [orientation, setOrientation] = useState<Orientation>(IDENTITY);
  const [orientedSrc, setOrientedSrc] = useState(previewSrc);

  // Rebuild the preview whenever the flip / rotation changes.
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    orientPreview(previewSrc, source.width, source.height, orientation)
      .then((u) => {
        if (cancelled) {
          if (u !== previewSrc) URL.revokeObjectURL(u);
          return;
        }
        url = u !== previewSrc ? u : null;
        setOrientedSrc(u);
      })
      .catch(() => setOrientedSrc(previewSrc));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [previewSrc, source.width, source.height, orientation]);

  const dims = orientedSize(source.width, source.height, orientation);

  const { width: tw, height: th } = res;
  const stretch = shapeStretch(dims.width, dims.height, tw, th);
  const smartOk = stretch <= SMART_SCALE_MAX + 1e-6;

  // Pick the best method automatically until the user chooses one, and step
  // away from a method that stops being possible (e.g. after a rotation).
  useEffect(() => {
    const best: ConversionMethod = smartOk ? "smart" : "ai";
    if (!methodTouched) {
      if (method !== best) setMethod(best);
    } else if (method === "smart" && !smartOk) {
      setMethod(best);
    }
  }, [smartOk, method, methodTouched]);

  // Live preview of the real result (Ambient fill is also shown under the AI overlay).
  const [preview, setPreview] = useState<{ url: string; key: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewMethod: "smart" | "ambient" = method === "smart" ? "smart" : "ambient";
  // AI Fill extends one axis at a time, so the image always fills it fully.
  const effPlacement: Placement = method === "ai" ? { ...placement, scale: 1 } : placement;
  const previewKey = JSON.stringify([previewMethod, tw, th, previewMethod === "smart" ? null : effPlacement, orientation]);
  useEffect(() => {
    if (previewMethod === "smart" && !smartOk) return;
    const ac = new AbortController();
    const t = setTimeout(() => {
      fetchPreview(
        small,
        { method: previewMethod, width: tw, height: th, placement: effPlacement, orientation },
        ac.signal,
      )
        .then((url) => {
          setPreviewError(null);
          setPreview((old) => {
            if (old) URL.revokeObjectURL(old.url);
            return { url, key: previewKey };
          });
        })
        .catch((e) => {
          if (!ac.signal.aborted) setPreviewError(e instanceof Error ? e.message : "Preview failed.");
        });
    }, 220);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, source.id, smartOk]);
  const previewStale = !preview || preview.key !== previewKey;
  const previewForMethod = preview && JSON.parse(preview.key)[0] === previewMethod ? preview.url : null;
  const layout = layoutPlacement(dims.width, dims.height, tw, th, effPlacement);
  const enlarge = layout.height / dims.height;
  // Enlargement of the original's pixels in the final image, for the chosen method.
  const detailEnlarge = enlargementFor(method, dims.width, dims.height, tw, th, effPlacement);
  const [enhance, setEnhance] = useState<Enhance>("sharpen");
  const enhanceUsed: Enhance = detailEnlarge > ENHANCE_MIN ? enhance : "off";

  const start = async () => {
    setError(null);
    const ac = new AbortController();
    abortRef.current = ac;
    const enhancing = enhanceUsed !== "off";
    const order: ConvertStage[] =
      method === "ai"
        ? ["preparing", ...(enhancing ? (["enhancing"] as const) : []), "generating", "upscaling", "compositing", "encoding"]
        : ["preparing", ...(enhancing ? (["enhancing"] as const) : []), method === "smart" ? "scaling" : "extending", "encoding"];
    setRunning({ stage: "preparing", message: "Starting", startedAt: Date.now(), order });
    try {
      const done = await convert(
        send,
        {
          method,
          width: tw,
          height: th,
          placement: method === "smart" ? undefined : effPlacement,
          orientation,
          enhance: enhanceUsed,
        },
        (e) => {
          if (e.type !== "stage") return;
          setRunning((r) => {
            if (!r) return r;
            // The model download only happens on a brand-new server; show it as its own step.
            const order = e.stage === "downloading" && !r.order.includes("downloading") ? (["downloading", ...r.order] as ConvertStage[]) : r.order;
            return { ...r, order, stage: e.stage, message: e.message, fraction: e.fraction };
          });
        },
        ac.signal,
      );
      if (result) discardResult(result);
      setResult(done);
      setView("result");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      if (!ac.signal.aborted) setError(e instanceof Error ? e.message : "Conversion failed.");
    } finally {
      setRunning(null);
      abortRef.current = null;
    }
  };



  const resultRef = useRef<Result | null>(null);
  resultRef.current = result;
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (resultRef.current) discardResult(resultRef.current);
    },
    [],
  );

  if (view === "result" && result) {
    return (
      <ResultView
        previewSrc={orientedSrc}
        source={{ ...source, ...dims }}
        result={result}
        onAdjust={() => {
          setView("edit");
          window.scrollTo({ top: 0 });
        }}
        onNew={onRemove}
      />
    );
  }

  const busy = !!running;

  return (
    <div className="mx-auto grid max-w-[1440px] gap-0 lg:grid-cols-[minmax(0,1fr)_440px]">
      {/* Stage */}
      <div className="relative border-white/[0.06] lg:sticky lg:top-16 lg:h-[calc(100dvh-4rem)] lg:border-r">
        <div className="flex h-full flex-col px-5 py-6 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist-600">Desktop preview</span>
              <span className="font-mono text-[11px] text-mist-300">
                {res.label} · {tw} × {th} · {aspectLabel(tw, th)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div role="toolbar" aria-label="Flip and rotate" className="flex items-center rounded-full border border-white/10 p-0.5">
                {(
                  [
                    ["Flip horizontally", <FlipHIcon key="h" width={15} height={15} />, () => setOrientation((o) => ({ ...o, flipH: !o.flipH })), orientation.flipH],
                    ["Flip vertically", <FlipVIcon key="v" width={15} height={15} />, () => setOrientation((o) => ({ ...o, flipV: !o.flipV })), orientation.flipV],
                    ["Rotate left", <RotateLeftIcon key="l" width={15} height={15} />, () => setOrientation((o) => rotateView(o, -90)), false],
                    ["Rotate right", <RotateRightIcon key="r" width={15} height={15} />, () => setOrientation((o) => rotateView(o, 90)), false],
                  ] as [string, React.ReactNode, () => void, boolean][]
                ).map(([label, icon, act, on]) => (
                  <button
                    key={label}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={label.startsWith("Flip") ? on : undefined}
                    disabled={busy}
                    onClick={act}
                    className={`grid h-8 w-8 place-items-center rounded-full transition-all active:scale-[0.92] disabled:opacity-40 ${
                      on ? "bg-glow/15 text-glow" : "text-mist-300 hover:bg-white/[0.06] hover:text-mist-100"
                    }`}
                  >
                    {icon}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy || (isIdentity(orientation) && placement === DEFAULT_PLACEMENT)}
                onClick={() => {
                  setPlacement(DEFAULT_PLACEMENT);
                  setOrientation(IDENTITY);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-mist-300 transition-all hover:border-white/25 hover:text-mist-100 active:scale-[0.97] disabled:opacity-40"
              >
                <RefreshIcon width={13} height={13} /> Reset
              </button>
            </div>
          </div>
          <div className="relative mt-5 min-h-[34vh] flex-1 sm:min-h-[48vh] lg:min-h-0">
            <div className="absolute inset-0">
              {method === "smart" ? (
                <ScalePreview
                  src={previewForMethod}
                  fallbackSrc={orientedSrc}
                  targetW={tw}
                  targetH={th}
                  loading={previewStale}
                  error={previewError}
                />
              ) : (
                <PlacementEditor
                  src={orientedSrc}
                  srcW={dims.width}
                  srcH={dims.height}
                  targetW={tw}
                  targetH={th}
                  placement={effPlacement}
                  onChange={setPlacement}
                  backgroundSrc={previewForMethod}
                  stale={previewStale}
                  hatch={method === "ai"}
                />
              )}
            </div>
          </div>
          <p className="mt-4 text-center text-[11.5px] text-mist-600">
            {method === "smart"
              ? "Preview of the final wallpaper: your whole image, filling the screen. Plain areas are widened; subjects keep their shape."
              : method === "ai"
                ? "Your whole wallpaper is kept. The striped sides will be painted by AI — shown underneath is the instant fill as a guide."
                : "Preview of the final wallpaper: your whole image, with the sides filled to match. Drag it to reposition."}
          </p>
        </div>
      </div>

      {/* Panel */}
      <aside className="bg-ink-950 lg:min-h-[calc(100dvh-4rem)]">
        <Section step="01" title="Wallpaper">
          <div className="flex items-center gap-4">
            <div className="h-[72px] shrink-0 overflow-hidden rounded-[10px] border border-white/10" style={{ aspectRatio: `${dims.width}/${dims.height}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={orientedSrc} alt="Uploaded wallpaper thumbnail" className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] text-mist-100" title={fileName}>
                {fileName}
              </p>
              <p className="mt-1 font-mono text-[11px] text-mist-500">
                {dims.width} × {dims.height} · {aspectLabel(dims.width, dims.height)}
              </p>
              <p className="font-mono text-[11px] text-mist-600">
                {source.format.toUpperCase()} · {(source.bytes / 1024 / 1024).toFixed(1)} MB
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              <label
                className={`cursor-pointer rounded-full border border-white/10 px-3 py-1 text-center text-[11px] text-mist-300 transition-colors hover:border-white/25 hover:text-mist-100 ${busy || replacing ? "pointer-events-none opacity-40" : ""}`}
              >
                {replacing ? "…" : "Replace"}
                <input
                  type="file"
                  accept={ACCEPT_ATTR}
                  className="sr-only"
                  disabled={busy || replacing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) onReplace(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={onRemove}
                disabled={busy}
                className="inline-flex items-center justify-center gap-1 rounded-full px-3 py-1 text-[11px] text-mist-500 transition-colors hover:text-danger disabled:opacity-40"
              >
                <CloseIcon width={11} height={11} /> Remove
              </button>
            </div>
          </div>
          {replaceError && <p className="mt-3 text-xs text-danger">{replaceError}</p>}
        </Section>

        <Section step="02" title="Your screen" aside={`${tw} × ${th}`}>
          <ResolutionPicker value={res} onChange={setRes} detected={detected} disabled={busy} />
        </Section>

        <Section step="03" title="How to fill the screen" aside={stretch > 1.01 ? `shape change ${stretch.toFixed(2)}×` : "same shape"}>
          <MethodPicker
            value={method}
            onChange={(m) => {
              setMethodTouched(true);
              setMethod(m);
            }}
            stretch={stretch}
            disabled={busy}
          />

          {method === "smart" ? (
            <p className="mt-5 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-4 text-[12.5px] leading-relaxed text-mist-500">
              The whole image fills the screen edge to edge — nothing added, nothing cut off. Only low-detail areas are
              widened; the preview shows exactly how it will look. Use the flip and rotate buttons above if needed.
            </p>
          ) : (
          <div className="mt-5 space-y-4 rounded-2xl border border-white/[0.06] bg-white/[0.015] p-4">
            {method !== "ai" && (
            <Slider
              label="Wallpaper size"
              value={placement.scale}
              min={0.5}
              max={1}
              step={0.01}
              format={(v) => (v >= 0.995 ? "Full height" : `${Math.round(v * 100)}% height`)}
              disabled={busy}
              onChange={(v) => setPlacement((p) => ({ ...p, scale: v }))}
            />
            )}
            <Slider
              label="Horizontal position"
              value={placement.x}
              min={0}
              max={1}
              step={0.005}
              format={(v) => (Math.abs(v - 0.5) < 0.01 ? "Centre" : v < 0.5 ? `${Math.round((0.5 - v) * 200)}% left` : `${Math.round((v - 0.5) * 200)}% right`)}
              disabled={busy}
              onChange={(v) => setPlacement((p) => ({ ...p, x: v }))}
            />
            {placement.scale < 1 && method !== "ai" && (
              <Slider
                label="Vertical position"
                value={placement.y}
                min={0}
                max={1}
                step={0.005}
                format={(v) => (Math.abs(v - 0.5) < 0.01 ? "Centre" : v < 0.5 ? `${Math.round((0.5 - v) * 200)}% up` : `${Math.round((v - 0.5) * 200)}% down`)}
                disabled={busy}
                onChange={(v) => setPlacement((p) => ({ ...p, y: v }))}
              />
            )}
            <p className="font-mono text-[11px] text-mist-500">
              Whole wallpaper shown at {layout.width} × {layout.height}
              {enlarge > 1.02 && <span className={enlarge > 1.5 ? "text-danger/90" : ""}> · enlarged {enlarge.toFixed(2)}×</span>}
            </p>
          </div>
          )}
        </Section>

        <Section step="04" title="Quality & convert">
          <div className="mb-4">
            <QualityPanel
              enlarge={detailEnlarge}
              srcW={dims.width}
              srcH={dims.height}
              width={tw}
              height={th}
              enhance={enhance}
              onEnhance={setEnhance}
              disabled={busy}
            />
          </div>
          {running ? (
            <ProgressPanel order={running.order} fraction={running.fraction} method={method} stage={running.stage} message={running.message} startedAt={running.startedAt} onCancel={() => abortRef.current?.abort()} />
          ) : (
            <>
              <button
                type="button"
                onClick={start}
                disabled={replacing}
                className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-mist-100 px-6 py-4 text-[15px] font-medium text-ink-950 shadow-[0_10px_40px_-10px_rgb(230_211_179/0.5)] transition-all duration-300 hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                Make my {tw} × {th} wallpaper
                <ArrowIcon className="transition-transform duration-300 group-hover:translate-x-0.5" />
              </button>
              {result && (
                <button type="button" onClick={() => setView("result")} className="mt-3 w-full text-center text-xs text-mist-500 underline decoration-white/20 underline-offset-4 hover:text-mist-100">
                  View previous result ({result.width} × {result.height})
                </button>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="mt-4 rounded-xl border border-danger/20 bg-danger/[0.06] px-4 py-3 text-[13px] leading-relaxed text-danger">
              {error}
            </p>
          )}
        </Section>
      </aside>
    </div>
  );
}
