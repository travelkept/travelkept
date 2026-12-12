/**
 * Photo file names (spec/trip-format.md, "Layout"): the photo's local time, then the start of its
 * content hash. The reduced copy and the original share the name and differ in extension.
 */
import { wallClockAt, type Photo } from "../domain";

const HASH_CHARS = 12;

// A photo's own time or coordinates changing (a camera's clock corrected) renames its files on
// save (`TripStore.saveWithPhotoTimes`); opening a trip corrects names an interrupted save left.
export function photoBaseName(photo: Photo): string {
  const hash = photo.contentHash.slice(0, HASH_CHARS);
  // A time read from the file's modification date is usually the copy time, so it is not shown.
  if (photo.timeSource === "file") return `undated_${hash}`;
  const w = wallClockAt(photo.time.instant, photo.time.zone);
  const p = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${p(w.year, 4)}-${p(w.month)}-${p(w.day)}_${p(w.hour)}-${p(w.minute)}-${p(w.second)}_${hash}`;
}

/**
 * Finds a photo's file among a folder's names by the hash at the end of the name, never by the whole name.
 */
export function findPhotoFile(names: string[], photo: Photo): string | undefined {
  return findPhotoFiles(names, photo)[0];
}

/** Every name that carries the photo's hash, for correcting names when a photo has more than one file. */
export function findPhotoFiles(names: string[], photo: Photo): string[] {
  const tail = `_${photo.contentHash.slice(0, HASH_CHARS)}.`;
  return names.filter((n) => n.includes(tail));
}
