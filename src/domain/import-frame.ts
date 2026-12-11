import { distanceMeters } from "./distance";
import type { TripContents } from "./import";
import { unwrapLongitudes } from "./longitudes";
import type { LogId, PhotoId, PlaceId } from "./model";
import { timeline } from "./timeline";

/** How far across the map an import may be framed whole: corner to corner of the box around its places. */
export const FRAME_ACROSS_METERS = 100_000;

export interface ImportFrame {
  /** The places to fit in view, each once, in the order the trip reaches them. */
  places: PlaceId[];
  /** The earliest log at those places: the one that becomes current. */
  log: LogId;
}

/**
 * What the map shows after an import (spec/features/photo-import.md, "After import"): the places
 * of the logs the import touched, that is logs holding a new photo or one moved into them. When
 * they are more than FRAME_ACROSS_METERS across, only the first day's, however wide. Nothing when
 * the import placed nothing.
 */
export function importFrame(before: TripContents, after: TripContents, newPhotoIds: readonly PhotoId[]): ImportFrame | undefined {
  const added = new Set(newPhotoIds);
  const logBefore = new Map(before.photos.map((p) => [p.id, p.logId]));
  const touched = new Set<LogId>();
  for (const photo of after.photos) {
    if (added.has(photo.id) || logBefore.get(photo.id) !== photo.logId) touched.add(photo.logId);
  }
  const places = new Map(after.places.map((p) => [p.id, p]));

  // Each day's touched logs that are at a place, with that place.
  const days = timeline(after.logs).map((day) =>
    day.entries.flatMap(({ log }) => {
      const place = log.placeId === undefined ? undefined : places.get(log.placeId);
      return touched.has(log.id) && place ? [{ log, place }] : [];
    }),
  );
  const all = days.flat();
  if (all.length === 0) return undefined;

  const lngs = unwrapLongitudes(all.map(({ place }) => place));
  const lats = all.map(({ place }) => place.lat);
  const across = distanceMeters(Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs));
  const chosen = across > FRAME_ACROSS_METERS ? (days.find((d) => d.length > 0) ?? []) : all;

  const [first] = chosen;
  if (!first) return undefined;
  return { places: [...new Set(chosen.map(({ place }) => place.id))], log: first.log.id };
}
