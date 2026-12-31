/**
 * Where a photo says it was taken. "stripped" is distinct from "absent" because the user needs a
 * different message: Android zeroes the coordinates of photos handed to apps without the
 * media-location permission, leaving the fields in place (spec/platform.md).
 */
export type PhotoCoords =
  /** `approximate` marks a point rounded for a place shown as area only (spec/trip-format.md). */
  | { kind: "present"; lat: number; lng: number; approximate?: true }
  | { kind: "absent" }
  | { kind: "stripped" };

/** Classifies coordinates as read from photo metadata, where a missing field is `undefined`. */
export function classifyCoords(lat: number | undefined, lng: number | undefined): PhotoCoords {
  if (lat === undefined && lng === undefined) return { kind: "absent" };
  if (lat === undefined || lng === undefined) return { kind: "stripped" };
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { kind: "stripped" };
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return { kind: "stripped" };
  // NOTE: exactly (0, 0) is treated as zeroed, so a real photo taken at that point in the
  // Atlantic needs its place set by hand. Revisit if a device is found that writes real zeros.
  if (lat === 0 && lng === 0) return { kind: "stripped" };
  return { kind: "present", lat, lng };
}
