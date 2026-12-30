/**
 * The device's share sheet (spec/features/trips.md, "Exporting a trip", "Share or save"). Not
 * every browser can share a file, and fewer a zip, so it is asked for the file itself.
 */
import { inAndroidApp } from "./android-app";

export function canShareFile(file: File): boolean {
  // The Android app offers Save alone.
  if (inAndroidApp()) return false;
  // Typed as always there, but missing in many browsers.
  const share = navigator as Partial<Pick<Navigator, "canShare">>;
  try {
    return share.canShare?.({ files: [file] }) === true;
  } catch {
    return false;
  }
}

/**
 * Whether saving is simply how this platform exports, so that offering no share is not something to
 * explain: the Android app saves to Downloads.
 */
export function savesByDesign(): boolean {
  return inAndroidApp();
}

/** Needs a tap of its own. Closing the share sheet is not an error; any other failure is thrown. */
export async function shareFile(file: File): Promise<"shared" | "cancelled"> {
  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    throw e;
  }
}
