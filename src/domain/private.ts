/** Keeping what is private private (spec/features/timeline.md, "Editing a log", "Private"). */
import type { TripContents } from "./import";

/**
 * `after` with a mark of its own on every photo that left a private log, by whatever path, for a log
 * that is not private or for none. A source log that is still there but no longer private had its
 * switch turned off by the user, so its photos are not marked. Gives `after` itself when nothing
 * needs a mark.
 */
export function keepPrivate(before: TripContents, after: TripContents): TripContents {
  const hidden = new Set(before.logs.filter((l) => l.private).map((l) => l.id));
  if (hidden.size === 0) return after;
  const logs = new Map(after.logs.map((l) => [l.id, l]));
  const was = new Map(before.photos.map((p) => [p.id, p.logId]));
  const photos = after.photos.map((photo) => {
    const from = was.get(photo.id);
    if (photo.private || from === undefined || !hidden.has(from)) return photo;
    const source = logs.get(from);
    if (logs.get(photo.logId)?.private || (source && !source.private)) return photo;
    return { ...photo, private: true as const };
  });
  return photos.some((p, i) => p !== after.photos[i]) ? { ...after, photos } : after;
}
