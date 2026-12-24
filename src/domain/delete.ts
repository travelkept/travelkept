import { keepGroups, withGroups } from "./groups";
import type { TripContents } from "./import";
import type { LogId, Photo } from "./model";

// Deleting logs by hand (spec/features/timeline.md, "Choosing logs", "Deleting logs").

/**
 * The trip without the chosen logs and their photos, and the photos removed, so the caller can
 * remove their files. A place one of the logs was at that no log is at any more goes with them;
 * a place no log was at before is not this edit's to remove. Throws for a log the trip lacks.
 */
export function deleteLogs(contents: TripContents, ids: readonly LogId[]): { contents: TripContents; photos: Photo[] } {
  const gone = new Set(ids);
  for (const id of gone) if (!contents.logs.some((l) => l.id === id)) throw new Error(`No log ${id}`);
  const logs = contents.logs.filter((l) => !gone.has(l.id));
  const photos = contents.photos.filter((p) => !gone.has(p.logId));
  const was = new Set(contents.logs.filter((l) => gone.has(l.id)).map((l) => l.placeId));
  const used = new Set(logs.map((l) => l.placeId));
  const places = contents.places.filter((p) => !was.has(p.id) || used.has(p.id));
  const after: TripContents = { ...contents, logs, photos, places };
  return { contents: withGroups(after, keepGroups(contents, after)), photos: contents.photos.filter((p) => gone.has(p.logId)) };
}
