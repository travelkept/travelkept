import { coverAt, type CoverCandidate, type EstimateKind, type LocalTime, type LogId, type Photo, type PhotoCoords, type PhotoId } from "../domain";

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

/** A shown photo as the cover rule reads it: one still loading is not said to have failed. */
export const asCandidate = (p: ShownPhoto): CoverCandidate => ({ id: p.id, coords: { kind: p.coords }, notLoaded: p.url === undefined && !p.loading });

/**
 * Which of a log's photos (in time order) is its cover, on its card and on its place's pin: the one
 * `chosen`, else the rule's (spec/features/photo-import.md, "Marks in the timeline"). Only photos
 * whose copy loaded are considered while any did, since a cover is there to be seen; one still
 * loading counts as loaded, so the cover does not change while photos fill in.
 */
export function coverIndex(photos: readonly ShownPhoto[], chosen?: PhotoId): number {
  return Math.max(0, coverAt(photos.map(asCandidate), chosen));
}

/**
 * The order to load some logs' photos in: each one's cover first, then all of them in turn.
 * `chosen` holds the covers the user chose.
 */
export function coversFirst(logs: readonly (readonly ShownPhoto[])[], chosen: ReadonlySet<PhotoId> = new Set()): PhotoId[] {
  return [...logs.flatMap((photos) => photos[coverIndex(photos, photos.find((p) => chosen.has(p.id))?.id)] ?? []), ...logs.flat()].map((p) => p.id);
}
