import type { Zone, ZoneSource } from "../domain";

/**
 * The zone a place's log time is read in (spec/features/map.md, "Adding a place"): the one at its
 * coordinates, as a photo's is, else the trip's home zone.
 */
export function placeZone(
  at: { lat: number; lng: number },
  zoneAt: (lat: number, lng: number) => Zone | undefined,
  homeZone: Zone,
): { zone: Zone; zoneSource: ZoneSource } {
  const fromPoint = zoneAt(at.lat, at.lng);
  return fromPoint ? { zone: fromPoint, zoneSource: "coordinates" } : { zone: homeZone, zoneSource: "trip" };
}
