"use client";

import { useCallback, useRef, useState } from "react";
import { checkSource } from "@/lib/client/api";
import { fitForSending, previewCopy, readFile } from "@/lib/client/shrink";
import type { SourceInfo } from "@/lib/shared/types";
import { BackIcon } from "./icons";
import { Landing, Nav } from "./Landing";
import { Workspace } from "./workspace/Workspace";

type Loaded = { source: SourceInfo; send: Blob; small: Blob; previewSrc: string; fileName: string };

const FLOW = ["Upload", "Resolution", "Convert", "Download"];

export function UnfoldApp() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef<Loaded | null>(null);
  loadedRef.current = loaded;

  const handleFile = useCallback(async (chosen: File) => {
    setError(null);
    setBusy(true);
    let previewSrc = "";
    try {
      const file = await readFile(chosen);
      previewSrc = URL.createObjectURL(file);
      const send = await fitForSending(file, previewSrc);
      const info = await checkSource(send);
      const small = await previewCopy(previewSrc);
      const prev = loadedRef.current;
      if (prev) URL.revokeObjectURL(prev.previewSrc);
      // What was chosen, not what it was turned into.
      const format = /\.hei[cf]$/i.test(chosen.name) || /hei[cf]/.test(chosen.type) ? "heic" : file.type.replace("image/", "").replace("jpeg", "jpg") || info.format;
      setLoaded({ source: { ...info, format, bytes: chosen.size, id: previewSrc }, send, small, previewSrc, fileName: file.name });
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (previewSrc) URL.revokeObjectURL(previewSrc);
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }, []);

  const remove = useCallback(() => {
    const prev = loadedRef.current;
    if (prev) URL.revokeObjectURL(prev.previewSrc);
    setLoaded(null);
    setError(null);
    window.scrollTo({ top: 0 });
  }, []);

  if (!loaded) return <Landing onFile={handleFile} busy={busy} error={error} />;

  return (
    <div className="min-h-dvh animate-fade">
      <Nav
        onHome={remove}
        right={
          <div className="flex items-center gap-6">
            <ol className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] md:flex" aria-label="Steps">
              {FLOW.map((s, i) => (
                <li key={s} className="flex items-center gap-2">
                  <span className={i === 0 ? "text-mist-600 line-through decoration-white/20" : "text-mist-500"}>{s}</span>
                  {i < FLOW.length - 1 && <span className="h-px w-4 bg-white/10" />}
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={remove}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 px-3.5 py-1.5 text-xs text-mist-300 transition-all hover:border-white/25 hover:text-mist-100 active:scale-[0.97]"
            >
              <BackIcon width={14} height={14} /> Start over
            </button>
          </div>
        }
      />
      <main>
        <Workspace
          key={loaded.source.id}
          source={loaded.source}
          send={loaded.send}
          small={loaded.small}
          previewSrc={loaded.previewSrc}
          fileName={loaded.fileName}
          onReplace={handleFile}
          onRemove={remove}
          replacing={busy}
          replaceError={error}
        />
      </main>
    </div>
  );
}
