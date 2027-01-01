/**
 * What is kept of place lookups on the device (spec/features/map.md, "Map provider", "Lookups kept
 * on the device"): where an answer lives, how long it lasts, and when a kept circle answers a
 * point. The store (src/storage) and the providers that use it share these.
 */
import { distanceMeters } from "./distance";
import type { TripId } from "./model";

type Point = { lat: number; lng: number };

/** A nearby-places answer for one point, a circle's places, or the city of a cell. */
export type LookupKind = "poi" | "circle" | "city";

const DAY_MS = 86_400_000;

/** How long each kind is used after it was asked; places change sooner than a city's name. */
export const KEPT_FOR_MS: Readonly<Record<LookupKind, number>> = { poi: 30 * DAY_MS, circle: 30 * DAY_MS, city: 60 * DAY_MS };

/** Rounded, and never "-0", so that two points that agree to the decimals share a key. */
const rounded = (point: Point, scale: number) => `${String(Math.round(point.lat * scale))},${String(Math.round(point.lng * scale))}`;

/** The exact point, to about 0.1 m, since distances and the 75 m cut depend on it. */
export const pointKey = (point: Point): string => rounded(point, 1e6);

/** A cell of about 11 m, which is all a city depends on. */
export const cellKey = (point: Point): string => rounded(point, 1e4);

/** Whether a kept circle holds everything within `reachMeters` of `point`. */
export function covers(circle: { centre: Point; radiusMeters: number }, point: Point, reachMeters = 75): boolean {
  return distanceMeters(circle.centre.lat, circle.centre.lng, point.lat, point.lng) + reachMeters <= circle.radiusMeters;
}

/** The answers kept. Keys and values are the providers' own; a kept "nothing" is `{ value: undefined }`. */
export interface LookupMemory {
  /** What is kept under `key` and when it was written, recording `trip` among those that asked. */
  get(kind: LookupKind, key: string, trip: TripId): Promise<{ value: unknown; writtenAt: number } | undefined>;
  /** Every entry of a kind, for finding a circle that holds a point. */
  list(kind: LookupKind): Promise<{ key: string; value: unknown; writtenAt: number }[]>;
  put(kind: LookupKind, key: string, value: unknown, trip: TripId): Promise<void>;
  forget(kind: LookupKind, key: string): Promise<void>;
  /** Removes `trip` from every entry and deletes the entries left with none (a trip removed for good). */
  dropTrip(trip: TripId): Promise<void>;
  /** Moves `from`'s entries to `to`, for a trip kept under a new identifier. */
  retag(from: TripId, to: TripId): Promise<void>;
}
