"use client";

import { useEffect, useState } from "react";
import { cannotSave, copyLink, isAndroid, openInBrowserUrl } from "@/lib/client/save";

const PILL = "inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm transition-all active:scale-[0.98]";

/** Ways out of an app's built-in browser. */
export function BrowserButtons() {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {isAndroid() && (
        <a href={openInBrowserUrl()} className={`${PILL} bg-mist-100 font-medium text-ink-950 hover:bg-white`}>
          Open in my browser
        </a>
      )}
      <button
        type="button"
        onClick={async () => setCopied(await copyLink())}
        className={`${PILL} border border-white/12 text-mist-100 hover:border-white/25 hover:bg-white/[0.04]`}
      >
        {copied ? "Link copied" : copied === false ? location.host : "Copy link"}
      </button>
    </div>
  );
}

/** Said before any work is done: inside this app, the finished picture couldn't be saved. */
export function InAppNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(cannotSave()), []);
  if (!show) return null;
  return (
    <div role="note" className="mb-4 rounded-[20px] border border-glow/25 bg-glow/[0.06] px-5 py-4 text-center">
      <p className="mb-3 text-sm leading-relaxed text-mist-100">
        You&apos;re in an app&apos;s built-in browser, which can&apos;t save pictures. Open Unfold in Chrome or Safari first.
      </p>
      <BrowserButtons />
    </div>
  );
}
