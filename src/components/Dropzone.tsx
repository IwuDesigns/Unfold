"use client";

import { useCallback, useRef, useState } from "react";
import { UploadIcon } from "./icons";

export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const ACCEPT_ATTR = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
export const MAX_BYTES = 25 * 1024 * 1024;

/** Client-side pre-check. The server re-validates the decoded image. */
export function checkFile(file: File): string | null {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const typeOk = ACCEPTED_TYPES.includes(file.type) || ["png", "jpg", "jpeg", "webp"].includes(ext);
  if (!typeOk) return "Please choose a PNG, JPG or WebP image.";
  if (file.size > MAX_BYTES) return "That image is larger than 25 MB.";
  if (file.size === 0) return "That file is empty.";
  return null;
}

type Props = {
  onFile: (file: File) => void;
  busy?: boolean;
  error?: string | null;
  inputId?: string;
};

export function Dropzone({ onFile, busy, error, inputId = "wallpaper-input" }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const depth = useRef(0);

  const take = useCallback(
    (files: FileList | null | undefined) => {
      const f = files?.[0];
      if (f) onFile(f);
    },
    [onFile],
  );

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current++;
        setDrag(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setDrag(false);
        if (!busy) take(e.dataTransfer.files);
      }}
      className={`group relative isolate overflow-hidden rounded-[28px] border transition-all duration-500 ease-out-expo ${
        drag
          ? "scale-[1.01] border-glow/60 bg-glow/[0.06]"
          : "border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.04]"
      }`}
    >
      {/* glow */}
      <div
        aria-hidden
        className={`pointer-events-none absolute -inset-px -z-10 rounded-[28px] opacity-0 transition-opacity duration-700 group-hover:opacity-100 ${drag ? "opacity-100" : ""}`}
        style={{
          background:
            "radial-gradient(60% 80% at 50% 0%, rgb(230 211 179 / 0.10), transparent 70%)",
        }}
      />
      <label
        htmlFor={inputId}
        className={`flex cursor-pointer flex-col items-center gap-6 px-8 py-12 text-center sm:flex-row sm:gap-8 sm:px-10 sm:py-10 sm:text-left ${busy ? "pointer-events-none" : ""}`}
      >
        {/* phone silhouette */}
        <span className="relative grid h-[104px] w-[52px] shrink-0 place-items-center rounded-[12px] border border-white/15 bg-ink-850 shadow-[0_20px_40px_-20px_rgb(0_0_0/0.8)] transition-transform duration-500 ease-out-expo group-hover:-translate-y-1">
          <span className="absolute top-1.5 h-1 w-4 rounded-full bg-white/10" />
          {busy ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-glow" />
          ) : (
            <UploadIcon className="text-glow transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5" />
          )}
        </span>
        <span className="flex-1">
          <span className="block text-lg font-medium tracking-tight text-mist-100">
            {busy ? "Reading your wallpaper…" : drag ? "Release to upload" : "Drop your phone wallpaper here"}
          </span>
          <span className="mt-1.5 block text-sm text-mist-500">
            or <span className="text-mist-100 underline decoration-white/25 underline-offset-4 group-hover:decoration-glow">browse files</span>{" "}
            · PNG, JPG or WebP up to 25 MB
          </span>
        </span>
        <span className="hidden shrink-0 rounded-full bg-mist-100 px-5 py-2.5 text-sm font-medium text-ink-950 transition-all duration-300 group-hover:bg-white group-active:scale-[0.97] sm:inline-flex">
          Choose image
        </span>
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPT_ATTR}
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="border-t border-white/5 bg-danger/[0.06] px-8 py-3 text-sm text-danger sm:px-10">
          {error}
        </p>
      )}
    </div>
  );
}
