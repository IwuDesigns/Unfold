/** Getting the finished picture onto the visitor's device, whatever kind of browser they are in. */

const ua = () => navigator.userAgent;

export const isAndroid = () => /Android/i.test(ua());
/** iPads say they are Macs; only the touch screen gives them away. */
export const isApplePhone = () => /iPhone|iPad|iPod/.test(ua()) || (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1);

/** The small browsers inside apps such as X, Instagram or Telegram. Most ignore downloads without a word. */
export function isInApp() {
  if (/FBAN|FBAV|Instagram|Twitter|TikTok|musical_ly|Bytedance|Snapchat|Pinterest|LinkedInApp|Telegram|WhatsApp|Line\/|MicroMessenger|Discord|Reddit/i.test(ua())) return true;
  if (isAndroid()) return /; wv\)/.test(ua());
  return /iPhone|iPad|iPod/.test(ua()) && !/Safari\//.test(ua());
}

export function canShareImages() {
  try {
    return !!navigator.canShare?.({ files: [new File([new Uint8Array(1)], "a.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

/** Neither a download nor the share sheet will work here. */
export const cannotSave = () => isInApp() && !canShareImages();

/** Open the phone's share sheet, which has "Save Image". False when it wouldn't open; closing it counts as fine. */
export async function shareImage(blob: Blob, name: string) {
  try {
    await navigator.share({ files: [new File([blob], name, { type: blob.type })] });
    return true;
  } catch (e) {
    return e instanceof DOMException && e.name === "AbortError";
  }
}

/** Android: hands the page to the phone's real browser. */
export const openInBrowserUrl = () =>
  `intent://${location.host}/#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;

export async function copyLink() {
  const link = location.origin;
  try {
    await navigator.clipboard.writeText(link);
    return true;
  } catch {
    const box = document.createElement("textarea");
    box.value = link;
    document.body.append(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    return ok;
  }
}
