/**
 * Which photo stands for a log or a group (spec/features/photo-import.md, "Marks in the timeline";
 * spec/features/timeline.md, "A group's own cover"). The one place the rule is written; it knows
 * nothing of who asks, so that groups, sharing and the screens can all use it.
 */
import type { PhotoCoords } from "./photo-coords";
import type { Log, Photo, PhotoId } from "./model";

/** What the rule reads of a photo. A screen says which copies did not load; the records have none. */
export interface CoverCandidate {
  id: PhotoId;
  coords: { kind: PhotoCoords["kind"] };
  /** Its copy did not load. One still loading is not said so, so that no cover changes meanwhile. */
  notLoaded?: boolean;
}

/**
 * Where a log's cover is among its photos, given in time order; -1 without photos. The user's
 * choice wins; else the earliest photo placed from its own coordinates, since a guessed photo makes
 * a poor picture of where the log is; else the earliest. Only photos that can be seen count while
 * any can.
 */
export function coverAt(photos: readonly CoverCandidate[], chosen?: PhotoId): number {
  const anyLoaded = photos.some((p) => p.notLoaded !== true);
  const seen = (p: CoverCandidate) => p.notLoaded !== true || !anyLoaded;
  const own = photos.findIndex((p) => p.id === chosen && seen(p));
  if (own >= 0) return own;
  const located = photos.findIndex((p) => seen(p) && p.coords.kind === "present");
  return located >= 0 ? located : photos.findIndex(seen);
}

/** A log's photos in the order its card shows them. */
export function ofLog<P extends Pick<Photo, "id" | "logId" | "time">>(photos: readonly P[], logId: Log["id"]): P[] {
  return photos.filter((p) => p.logId === logId).sort((a, b) => a.time.instant - b.time.instant || (a.id < b.id ? -1 : 1));
}

/**
 * Each stop's cover, stops without photos left out, and the group's: the one chosen for it while a
 * stop holds it, else the first of the stops' covers.
 */
export function groupCovers<P extends CoverCandidate & Pick<Photo, "logId" | "time">>(
  photos: readonly P[],
  stops: readonly Log[],
  chosen: PhotoId | undefined,
): { lead: P | undefined; covers: P[] } {
  const byStop = stops.map((stop) => ({ stop, own: ofLog(photos, stop.id) }));
  const covers = byStop.flatMap(({ stop, own }) => own[coverAt(own, stop.cover)] ?? []);
  const picked = byStop.flatMap(({ own }) => own).find((p) => p.id === chosen && p.notLoaded !== true);
  return { lead: picked ?? covers[0], covers };
}
