import type { EstimateKind, LocalTime, LogId, Photo, PhotoCoords, PhotoId } from "../domain";

/** Image URLs of the stored copies, per photo. */
export type PhotoUrls = Partial<Record<PhotoId, string>>;

/**
 * A photo as the screens show it: its stored copy, and what the import recorded about it. A photo
 * whose copy could not be loaded has no `url` but is still shown as a photo of its log, so counts
 * and times come from the trip's records, not from what loaded (spec/features/photo-import.md,
 * "After import").
 */
export interface ShownPhoto {
  /** The photo record's identifier, so the edit form can say which photos to move. */
  id: PhotoId;
  url: string | undefined;
  /** Not read yet, as against a copy that did not load: it holds its place with no words. */
  loading: boolean;
  time: LocalTime;
  /** Whether the time came from the photo or from its file, which never stretches a card's range. */
  timeSource: Photo["timeSource"];
  coords: PhotoCoords["kind"];
  estimated?: EstimateKind | undefined;
}

/** Each log's photos, in time order, with their stored copies where those loaded. */
export function photosByLog(photos: readonly Photo[], urls: PhotoUrls, loading: ReadonlySet<PhotoId> = new Set()): Partial<Record<LogId, ShownPhoto[]>> {
  const byLog: Partial<Record<LogId, ShownPhoto[]>> = {};
  const ordered = [...photos].sort((a, b) => a.time.instant - b.time.instant || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const p of ordered) {
    (byLog[p.logId] ??= []).push({ id: p.id, url: urls[p.id], loading: loading.has(p.id), time: p.time, timeSource: p.timeSource, coords: p.coords.kind, estimated: p.estimated });
  }
  return byLog;
}

/**
 * Which of a log's photos (in time order) is its cover, on its card and on its place's pin: the
 * earliest placed from its own coordinates, else the earliest (spec/features/photo-import.md,
 * "Marks in the timeline"). A guessed photo would make a poor picture of where the log is. Only
 * photos whose copy loaded are considered while any did, since a cover is there to be seen; one
 * still loading counts as loaded, so the cover does not change while photos fill in.
 */
export function coverIndex(photos: readonly ShownPhoto[]): number {
  const loaded = (p: ShownPhoto) => p.url !== undefined || p.loading;
  const anyLoaded = photos.some(loaded);
  const seen = (p: ShownPhoto) => loaded(p) || !anyLoaded;
  const located = photos.findIndex((p) => seen(p) && p.coords === "present");
  return located >= 0 ? located : Math.max(0, photos.findIndex(seen));
}

/** The order to load some logs' photos in: each one's cover first, then all of them in turn. */
export function coversFirst(logs: readonly (readonly ShownPhoto[])[]): PhotoId[] {
  return [...logs.flatMap((photos) => photos[coverIndex(photos)] ?? []), ...logs.flat()].map((p) => p.id);
}
