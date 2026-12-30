/** The words of sharing a trip as a file (spec/features/trips.md, "Exporting a trip" and "Import a trip"). */
import { plural } from "./format";

/** A megabyte as phones and computers show file sizes. */
const MB = 1_000_000;

export function sizeWords(bytes: number): string {
  if (bytes < MB) return "under 1 MB";
  const megabytes = Math.round(bytes / MB);
  if (megabytes < 1000) return `about ${String(megabytes)} MB`;
  return `about ${String(Math.round(bytes / (100 * MB)) / 10)} GB`;
}

export function estimateLine(photos: number, bytes: number): string {
  return `${String(photos)} ${plural(photos, "photo", "photos")} · ${sizeWords(bytes)}`;
}

/** What is marked private, under "Leave out private". */
export function privateLine({ logs, photos }: { logs: number; photos: number }): string {
  if (logs === 0 && photos === 0) return "Nothing is marked private";
  const parts = [logs > 0 && `${String(logs)} ${plural(logs, "log", "logs")}`, photos > 0 && `${String(photos)} ${plural(photos, "photo", "photos")}`].filter((p) => p !== false);
  return `${parts.join(" and ")} ${logs + photos === 1 ? "is" : "are"} private`;
}

export const progressWords = (done: number, total: number): string => `Preparing… ${String(done)} of ${String(total)} ${plural(total, "photo", "photos")}`;

/** The quiet line of a trip imported from a shared file (spec/features/trips.md, "Import a trip"). */
export const importedLine = (sharedBy: string | undefined): string => (sharedBy === undefined ? "Imported from a file" : `Imported from a file · ${sharedBy}`);

/**
 * What Replace's confirm adds about what the device's version loses (spec/features/trips.md, "A
 * trip the device already holds"): what a partial file left out, and places it holds only as
 * areas. A part whose count is 0 is not said; a whole file's missing items are what Replace means.
 */
export function replaceLosses(missing: { logs: number; photos: number; approximatePlaces: number }, partial: boolean): string | undefined {
  const { logs, photos, approximatePlaces: places } = missing;
  const gone = partial ? [logs > 0 && `${String(logs)} ${plural(logs, "log", "logs")}`, photos > 0 && `${String(photos)} ${plural(photos, "photo", "photos")}`].filter((p) => p !== false).join(" and ") : "";
  const areas = places > 0 ? `${String(places)} ${plural(places, "place becomes an approximate area", "places become approximate areas")}` : "";
  if (gone === "") return areas === "" ? undefined : `${areas}.`;
  return `This file was shared with some things left out. Replacing removes ${gone} of this device's version that the file doesn't have${areas === "" ? "" : `, and ${areas}`}.`;
}
