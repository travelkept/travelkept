/**
 * Correcting a camera's clock for all its photos at once (spec/features/photo-import.md,
 * "Correcting a camera's clock"). Signatures only, written with the tests; not built yet.
 */
import type { TripContents } from "./import";
import type { Photo, PlaceId } from "./model";

/** A camera of the trip, as "Camera clocks…" lists it. */
export interface CameraSummary {
  camera: string;
  /** Every photo naming the camera, those with a time from the file too. */
  photoCount: number;
  /** The camera's earliest photo with a time from the photo, if it has one. */
  firstPhoto?: Photo;
  /** Whether it is the clock the others are compared to. */
  reference: boolean;
  /** Its recorded correction in minutes; absent when never corrected, 0 when said to be right. */
  correction?: number;
}

/**
 * How many of a camera's photos (with a time from the photo) are at another place after than
 * before, and, when they all leave one place for one other, which: `null` is no place. `from` and
 * `to` are absent when the photos come from or go to more than one.
 */
export interface PlaceChange {
  moved: number;
  from?: PlaceId | null;
  to?: PlaceId | null;
}

/** A row of the to-do list's "Camera clock may be wrong". */
export interface CameraTodo {
  camera: string;
  /** The shift still needed at the photos' current times, in minutes; positive when behind. */
  shiftMinutes: number;
  /** What correcting by the suggestion would change. */
  change: PlaceChange;
}

function notBuilt(...args: unknown[]): never {
  throw new Error(`not built yet (${String(args.length)} arguments): spec/features/photo-import.md, "Correcting a camera's clock"`);
}

export function cameraName(make: string | undefined, model: string | undefined): string | undefined {
  return notBuilt(make, model);
}
export function referenceCamera(contents: TripContents): string | undefined {
  return notBuilt(contents);
}
export function cameras(contents: TripContents): CameraSummary[] {
  return notBuilt(contents);
}
export function suggestCorrection(contents: TripContents, camera: string): number | undefined {
  return notBuilt(contents, camera);
}
export function cameraTodos(contents: TripContents): CameraTodo[] {
  return notBuilt(contents);
}
export function correctClock(contents: TripContents, camera: string, offsetMinutes: number, now: number): TripContents {
  return notBuilt(contents, camera, offsetMinutes, now);
}
export function placeChange(before: TripContents, after: TripContents, camera: string): PlaceChange {
  return notBuilt(before, after, camera);
}
