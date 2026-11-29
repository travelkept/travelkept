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

/** What an error report says about where it happened. */
export function environment(): string {
  return navigator.userAgent;
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}
