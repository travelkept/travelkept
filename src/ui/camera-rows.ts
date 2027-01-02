import type { CameraTodo, LogId, PlaceChange, TripContents } from "../domain";
import { clockRowReason, type ChangeWords } from "./camera-clock-words";
import type { Language } from "./language";
import { placeName } from "./log-parts";
import type { ShownPhoto } from "./shown-photos";

/** A row of the to-do list's "Camera clock may be wrong", ready to show. */
export interface CameraRow {
  camera: string;
  /** The camera's photos with a time from the photo, in time order. */
  photos: readonly ShownPhoto[];
  reason: string;
  /** The log of the first of those photos, which the row shows in the trip. */
  logId: LogId | undefined;
}

/** A change of places in words: a place with no name by its coordinates, as elsewhere. */
export function changeWords(language: Language, contents: TripContents, change: PlaceChange): ChangeWords {
  const name = (id: NonNullable<PlaceChange["from"]>) => placeName(contents.places.find((p) => p.id === id), language);
  return {
    moved: change.moved,
    ...(change.from !== undefined && { from: change.from === null ? null : name(change.from) }),
    ...(change.to !== undefined && { to: change.to === null ? null : name(change.to) }),
  };
}

/** The camera's photos with a time from the photo, as the screens show them, in time order. */
function cameraPhotos(contents: TripContents, camera: string, shown: Partial<Record<LogId, readonly ShownPhoto[]>>): ShownPhoto[] {
  const ids = new Set(contents.photos.filter((p) => p.camera === camera && p.timeSource === "metadata").map((p) => p.id));
  return Object.values(shown).flatMap((photos) => (photos ?? []).filter((p) => ids.has(p.id))).sort((a, b) => a.time.instant - b.time.instant);
}

/** The rows for the cameras `todos` lists, with each one's sentence. */
export function cameraRows(language: Language, contents: TripContents, todos: readonly CameraTodo[], shown: Partial<Record<LogId, readonly ShownPhoto[]>>): CameraRow[] {
  return todos.map(({ camera, shiftMinutes, change }) => {
    const photos = cameraPhotos(contents, camera, shown);
    return {
      camera,
      photos,
      reason: clockRowReason(language, shiftMinutes, changeWords(language, contents, change)),
      logId: contents.photos.find((p) => p.id === photos[0]?.id)?.logId,
    };
  });
}
