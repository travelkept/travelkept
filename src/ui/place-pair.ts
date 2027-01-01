import type { Log, Place, PlaceToCheck } from "../domain";

/**
 * A "Places to check" row's two places, the earlier first: the one whose first log is earlier
 * (spec/features/photo-import.md, "Places to check"). A place with no log comes second.
 */
export function earlierFirst({ place, other }: PlaceToCheck, logs: readonly Log[]): [Place, Place] {
  const first = (id: Place["id"]) => Math.min(...logs.filter((l) => l.placeId === id).map((l) => l.time.instant));
  return first(place.id) < first(other.id) ? [place, other] : [other, place];
}
