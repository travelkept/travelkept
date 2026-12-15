import { plural } from "./format";

/** What is left on the to-do list: its photos, and its logs without photos, each a place. */
export interface TodoLeft {
  photos: number;
  places: number;
}

/**
 * The to-do list's heading line before the trip's name (spec/features/photo-import.md, "A to-do
 * list"): photos and places counted apart, so it never calls a place a photo. "18 photos · 2 places
 * left", or only the one there is.
 */
export function leftWords({ photos, places }: TodoLeft): string {
  const photoWords = `${String(photos)} ${plural(photos, "photo", "photos")}`;
  const placeWords = `${String(places)} ${plural(places, "place", "places")}`;
  if (places === 0) return `${photoWords} left`;
  if (photos === 0) return `${placeWords} left`;
  return `${photoWords} · ${placeWords} left`;
}
