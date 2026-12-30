/** What the export sheet says of the file (spec/features/trips.md, "Exporting a trip"). */

/** A megabyte as phones and computers show file sizes. */
const MB = 1_000_000;

export function sizeWords(bytes: number): string {
  if (bytes < MB) return "under 1 MB";
  const megabytes = Math.round(bytes / MB);
  if (megabytes < 1000) return `about ${String(megabytes)} MB`;
  return `about ${String(Math.round(bytes / (100 * MB)) / 10)} GB`;
}

export function estimateLine(photos: number, bytes: number): string {
  return `${String(photos)} ${photos === 1 ? "photo" : "photos"} · ${sizeWords(bytes)}`;
}
