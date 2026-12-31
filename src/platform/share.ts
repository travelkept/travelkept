// Handing an image to the rest of the device (spec/features/sharing.md, "Sharing as an image").
import { inAndroidApp } from "./android-app";

/** Whether the system's share sheet takes image files here, as on most phones. */
export function canShareImages(): boolean {
  // Typed as always there, but missing in most desktop browsers and in the Android app's page.
  const share = navigator as Partial<Pick<Navigator, "canShare" | "share">>;
  if (!share.canShare || !share.share) return false;
  return navigator.canShare({ files: [new File([], "image.jpg", { type: "image/jpeg" })] });
}

/** Opens the share sheet with the file. Closing the sheet is an answer, not a failure. */
export async function shareImage(file: File): Promise<void> {
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    throw error;
  }
}

/** In a browser only: the Android app saves to Downloads instead, though its page has a clipboard. */
export function canCopyImage(): boolean {
  if (inAndroidApp()) return false;
  const clipboard = navigator.clipboard as Partial<Clipboard> | undefined;
  return typeof ClipboardItem !== "undefined" && typeof clipboard?.write === "function";
}

/** Takes the image still being made, so the copy starts straight from the tap, as Safari requires. */
export async function copyImage(png: Promise<Blob>): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
