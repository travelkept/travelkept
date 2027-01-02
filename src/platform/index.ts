/**
 * The browser's private file storage for the app, or undefined when the browser has none
 * (spec/trip-format.md, "Where the folders live"). Storage that exists but fails to open throws:
 * that is an error to show, not a missing feature.
 */
export async function deviceStorageTop(): Promise<FileSystemDirectoryHandle | undefined> {
  // Typed as always there, but missing in older browsers and some private windows.
  const storage = navigator.storage as StorageManager | undefined;
  if (typeof storage?.getDirectory !== "function") return undefined;
  return storage.getDirectory();
}

/** The device's languages, as the browser lists them in order of preference. */
export function deviceLanguages(): readonly string[] {
  // The list is empty in a few embedded browsers that still name one language.
  return navigator.languages.length > 0 ? navigator.languages : [navigator.language];
}

/** What an error report says about where it happened. */
/**
 * The app's version and the short commit it is built from, such as "0.1.0 · a1b2c3d", or the
 * version alone for a build that could not tell its commit (spec/platform.md, "Versions").
 */
export function appVersion(): string {
  return __APP_COMMIT__ ? `${__APP_VERSION__} · ${__APP_COMMIT__}` : __APP_VERSION__;
}

export function environment(): string {
  return navigator.userAgent;
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

/** Whether the browser offers the clipboard at all; a copy can still be refused (spec/features/map.md, "Finding points with an assistant"). */
export function canCopyText(): boolean {
  // Typed as always there, but missing in an insecure page and some embedded browsers.
  const clipboard = navigator.clipboard as Clipboard | undefined;
  return typeof clipboard?.writeText === "function";
}

/**
 * Whether the browser can run work in background workers (spec/platform.md, "Work in the
 * background"). Without them the page does that work itself.
 */
export function canWorkInBackground(): boolean {
  return typeof Worker === "function";
}

/** The zone this device's clock is set to, as a zone name ("Asia/Taipei"). */
export function deviceZone(): { kind: "iana"; name: string } {
  return { kind: "iana", name: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

export { apkAddress, currentApkAddress, currentInstallHint, installHint, keepStorage, onInstallChange, promptInstall, watchInstallOffers, type InstallHint } from "./install";
export { browserUpdates, noUpdates, readyUpdates, scriptedUpdates, type UpdateCheck, type UpdateSource } from "./update";
export { canDrawMap, isOnline, onOnline } from "./map";
export { appAuthorize, appSignOut, photoLocations, saveDownload, type PhotoLocations } from "./android-app";
export { currentMapLink } from "./map-link";
export { canCopyImage, canShareImages, copyImage, shareImage } from "./share";
export { howToSignIn } from "./sign-in";
