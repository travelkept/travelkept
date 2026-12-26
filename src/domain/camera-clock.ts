/**
 * Correcting a camera's clock for all its photos at once (spec/features/photo-import.md,
 * "Correcting a camera's clock"): which camera took a photo, which camera is the clock the others
 * are compared to, when a camera's clock looks wrong and by how much, and what a correction does.
 */
import { keepGroups, withGroups } from "./groups";
import { distanceMeters } from "./distance";
import { placeAgain, type TripContents } from "./import";
import { onCameraClock, type CameraClock, type Log, type Photo, type PlaceId, type Trip } from "./model";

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

// TODO: first guesses, to tune on a real trip (spec/open-questions.md, "Telling a camera's clock is wrong").
/** A camera photo lines up with a reference photo taken this close in time, and, with coordinates of its own, this close in place. */
const MATCH_MINUTES = 5;
const MATCH_METERS = 100;
/** Shifts of up to this many minutes either way are tried, and a correction is offered up to it. */
const MAX_SHIFT_MINUTES = 48 * 60;
/** A suggestion lines up at least this many photos, and at least a fifth of the camera's. */
const MIN_LINED = 3;
const MIN_SHARE_DENOMINATOR = 5;
/** ...and more than this many times as many as no shift does. */
const MIN_GAIN = 2;
/** ...and is at least this many minutes. */
const MIN_SHIFT_MINUTES = 10;
/** Shifts that tie must all lie within this many minutes of one another. */
const TIE_SPREAD_MINUTES = 30;

const MINUTE_MS = 60_000;

/**
 * A camera as one text, from the make and model its photo names (spec/features/photo-import.md,
 * "Reading metadata"): spaces trimmed and runs of spaces made one, the model alone when it already
 * begins with the make, ignoring case ("Canon" and "Canon EOS R5" are "Canon EOS R5"), none when
 * neither is there.
 */
export function cameraName(make: string | undefined, model: string | undefined): string | undefined {
  const [m, n] = [make, model].map((v) => (v ?? "").replace(/\s+/g, " ").trim());
  if (!m && !n) return undefined;
  if (!m || !n) return m || n;
  return n.toLowerCase().startsWith(m.toLowerCase()) ? n : `${m} ${n}`;
}

const hasTime = (p: Photo) => p.timeSource === "metadata";
/** A photo placed from its own coordinates, with a time from the photo: what a reference clock is made of. */
const placedByItself = (p: Photo) => p.coords.kind === "present" && hasTime(p);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byPhotoTime = (a: Photo, b: Photo) => a.time.instant - b.time.instant || compare(a.contentHash, b.contentHash);
/** Times are compared to the minute (spec: "Which photos count"). */
const minuteOf = (p: Photo) => Math.floor(p.time.instant / MINUTE_MS);

const correctionOf = (trip: Trip, camera: string): number | undefined => trip.cameraClocks?.find((c) => c.camera === camera)?.offsetMinutes;

/**
 * The clock the other cameras are compared to: the camera with the most photos placed from their
 * own coordinates with a time from the photo, the name first in alphabetical order on a tie; none
 * when no photo is.
 */
export function referenceCamera(contents: TripContents): string | undefined {
  const counts = new Map<string, number>();
  for (const p of contents.photos) if (p.camera !== undefined && placedByItself(p)) counts.set(p.camera, (counts.get(p.camera) ?? 0) + 1);
  let best: { camera: string; count: number } | undefined;
  for (const [camera, count] of counts) {
    if (!best || count > best.count || (count === best.count && compare(camera, best.camera) < 0)) best = { camera, count };
  }
  return best?.camera;
}

/** Every camera that took photos in the trip: the reference first, then the others by their first photos. */
export function cameras(contents: TripContents): CameraSummary[] {
  const reference = referenceCamera(contents);
  const found = new Map<string, { photoCount: number; firstPhoto?: Photo }>();
  for (const p of contents.photos) {
    if (p.camera === undefined) continue;
    const entry = found.get(p.camera) ?? { photoCount: 0 };
    entry.photoCount += 1;
    if (hasTime(p) && (!entry.firstPhoto || byPhotoTime(p, entry.firstPhoto) < 0)) entry.firstPhoto = p;
    found.set(p.camera, entry);
  }
  const summaries = [...found].map(([camera, { photoCount, firstPhoto }]): CameraSummary => {
    const correction = correctionOf(contents.trip, camera);
    return { camera, photoCount, ...(firstPhoto && { firstPhoto }), reference: camera === reference, ...(correction !== undefined && { correction }) };
  });
  // A camera with no photo of its own time has no first photo, so it comes last.
  const order = (a: CameraSummary, b: CameraSummary) => {
    if (a.reference !== b.reference) return a.reference ? -1 : 1;
    if (a.firstPhoto && b.firstPhoto) return byPhotoTime(a.firstPhoto, b.firstPhoto);
    if (a.firstPhoto !== b.firstPhoto) return a.firstPhoto ? -1 : 1;
    return compare(a.camera, b.camera);
  };
  return summaries.sort(order);
}

/**
 * The camera's correction that would line its photos up with the reference's, at the times they
 * show now (spec/features/photo-import.md, "When a clock looks wrong"): its recorded correction
 * (none counts as 0) plus the best shift, when that shift is trustworthy; otherwise none.
 */
export function suggestCorrection(contents: TripContents, camera: string): number | undefined {
  const shift = bestShift(contents, camera);
  return shift === undefined ? undefined : (correctionOf(contents.trip, camera) ?? 0) + shift;
}

function bestShift(contents: TripContents, camera: string): number | undefined {
  const reference = referenceCamera(contents);
  if (reference === undefined || reference === camera) return undefined;
  const mine = contents.photos.filter((p) => p.camera === camera && hasTime(p));
  if (mine.length === 0) return undefined;
  // Sorted, so the reference photos near a camera photo are found by binary search and the
  // shifts they line it up at are met in order: every shift is not tried against every pair.
  const refs = contents.photos
    .filter((p) => p.camera === reference && placedByItself(p))
    .map((p) => ({ minute: minuteOf(p), coords: p.coords }))
    .sort((a, b) => a.minute - b.minute);

  const size = 2 * MAX_SHIFT_MINUTES + 1;
  // lined[s + MAX] is how many photos line up when every photo is shifted by s minutes, as a
  // running sum of the starts and ends of the ranges of shifts at which each photo lines up.
  const edges = new Int32Array(size + 1);
  for (const p of mine) {
    const t = minuteOf(p);
    let counted = -MAX_SHIFT_MINUTES - 1;
    for (let i = firstAtOrAfter(refs, t - MAX_SHIFT_MINUTES - MATCH_MINUTES); i < refs.length; i++) {
      const ref = refs[i];
      if (!ref || ref.minute > t + MAX_SHIFT_MINUTES + MATCH_MINUTES) break;
      if (p.coords.kind === "present" && ref.coords.kind === "present" && distanceMeters(p.coords.lat, p.coords.lng, ref.coords.lat, ref.coords.lng) > MATCH_METERS) continue;
      // The ranges come in order, so what an earlier reference photo covered is skipped, and a
      // photo counts once at a shift however many reference photos it lines up with.
      const from = Math.max(ref.minute - t - MATCH_MINUTES, -MAX_SHIFT_MINUTES, counted + 1);
      const to = Math.min(ref.minute - t + MATCH_MINUTES, MAX_SHIFT_MINUTES);
      if (from > to) continue;
      edges[from + MAX_SHIFT_MINUTES] = (edges[from + MAX_SHIFT_MINUTES] ?? 0) + 1;
      edges[to + MAX_SHIFT_MINUTES + 1] = (edges[to + MAX_SHIFT_MINUTES + 1] ?? 0) - 1;
      counted = to;
    }
  }
  const lined = new Int32Array(size);
  let running = 0;
  let best = 0;
  for (let i = 0; i < size; i++) {
    running += edges[i] ?? 0;
    lined[i] = running;
    best = Math.max(best, running);
  }
  // "No shift" is the times the camera recorded, before any correction of ours
  // (spec/features/photo-import.md, "When a clock looks wrong").
  const without = lined[MAX_SHIFT_MINUTES - (correctionOf(contents.trip, camera) ?? 0)] ?? 0;
  if (best < MIN_LINED || best * MIN_SHARE_DENOMINATOR < mine.length || best <= MIN_GAIN * without) return undefined;

  const ties: number[] = [];
  for (let i = 0; i < size; i++) if (lined[i] === best) ties.push(i - MAX_SHIFT_MINUTES);
  const [first, last] = [ties[0], ties.at(-1)];
  if (first === undefined || last === undefined || last - first > TIE_SPREAD_MINUTES) return undefined;
  // The middle one; the earlier of the two middle ones when there is an even number.
  const shift = ties[Math.floor((ties.length - 1) / 2)];
  return shift === undefined || Math.abs(shift) < MIN_SHIFT_MINUTES ? undefined : shift;
}

/** The index of the first reference photo at or after `minute`. */
function firstAtOrAfter(refs: { minute: number }[], minute: number): number {
  let lo = 0;
  let hi = refs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((refs[mid]?.minute ?? Infinity) < minute) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The to-do list's "Camera clock may be wrong" rows: cameras with a suggestion and no recorded
 * correction, in the order of their first photos, each with what the suggestion would change.
 */
export function cameraTodos(contents: TripContents): CameraTodo[] {
  const rows: CameraTodo[] = [];
  for (const { camera, reference, correction } of cameras(contents)) {
    if (reference || correction !== undefined) continue;
    const suggested = suggestCorrection(contents, camera);
    if (suggested === undefined) continue;
    rows.push({ camera, shiftMinutes: suggested, change: placeChange(contents, correctClock(contents, camera, suggested, 0), camera) });
  }
  return rows;
}

/** Where each of the camera's photos with a time from the photo is, by log place; `null` is no place. */
function placesOf(contents: TripContents, camera: string): Map<string, PlaceId | null> {
  const placeOfLog = new Map(contents.logs.map((l) => [l.id, l.placeId ?? null]));
  return new Map(contents.photos.filter((p) => p.camera === camera && hasTime(p)).map((p) => [p.id, placeOfLog.get(p.logId) ?? null]));
}

/** What `after` changes for the camera's photos with a time from the photo, against `before`. */
export function placeChange(before: TripContents, after: TripContents, camera: string): PlaceChange {
  const then = placesOf(before, camera);
  const now = placesOf(after, camera);
  const from = new Set<PlaceId | null>();
  const to = new Set<PlaceId | null>();
  let moved = 0;
  for (const [id, was] of then) {
    const is = now.get(id);
    if (is === undefined || is === was) continue;
    moved += 1;
    from.add(was);
    to.add(is);
  }
  const [onlyFrom] = from;
  const [onlyTo] = to;
  // A pair only when every moved photo leaves one place for one other.
  return { moved, ...(from.size === 1 && to.size === 1 && onlyFrom !== undefined && onlyTo !== undefined && { from: onlyFrom, to: onlyTo }) };
}

/**
 * Records the camera's correction and moves its photos by the difference from the one they have
 * (spec/features/photo-import.md, "What a correction does"). Photos with a time from the photo
 * move, their zone kept, and a log's time follows its earliest photo unless the user set it. Then
 * the camera's photos with no coordinates of their own that an import estimated or left with no
 * place, in logs nobody has dealt with, are placed again at their new times. Files are the
 * store's to rename afterwards.
 */
export function correctClock(contents: TripContents, camera: string, offsetMinutes: number, now: number): TripContents {
  const { trip } = contents;
  const clocks: CameraClock[] = trip.cameraClocks?.some((c) => c.camera === camera)
    ? trip.cameraClocks.map((c) => (c.camera === camera ? { camera, offsetMinutes } : c))
    : [...(trip.cameraClocks ?? []), { camera, offsetMinutes }];
  const recorded: TripContents = { ...contents, trip: { ...trip, cameraClocks: clocks } };
  const difference = offsetMinutes - (correctionOf(trip, camera) ?? 0);
  if (difference === 0) return recorded;

  const moves = (p: Photo) => p.camera === camera && onCameraClock(p);
  const photos = recorded.photos.map((p) => (moves(p) ? { ...p, time: { ...p.time, instant: p.time.instant + difference * MINUTE_MS }, clockApplied: offsetMinutes } : p));
  // Logs follow their earliest photo now, so what vouches for a place does so at the right time
  // when the photos are placed again.
  const earliest = new Map<string, Photo>();
  for (const p of photos) {
    const e = earliest.get(p.logId);
    if (!e || byPhotoTime(p, e) < 0) earliest.set(p.logId, p);
  }
  const movedLogs = new Set(photos.filter((p, i) => p !== recorded.photos[i] && moves(p)).map((p) => p.logId));
  const retimed = (l: Log): Log => {
    const first = earliest.get(l.id);
    return movedLogs.has(l.id) && !l.timeSetByUser && first ? { ...l, time: first.time } : l;
  };
  const after = placeAgain({ ...recorded, photos, logs: recorded.logs.map(retimed) }, moves, now);
  // A group's span is the one it had before the clock moved, so its record is worked out from
  // there and not from the retimed logs `placeAgain` saw.
  return withGroups(after, keepGroups(contents, withGroups(after, contents.groups)));
}
