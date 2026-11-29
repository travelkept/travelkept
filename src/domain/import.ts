/**
 * Turning selected photos into logs and places (spec/features/photo-import.md). Reading the files
 * is the photo provider's job; this decides what the readings mean.
 */
import type { Log, LogId, Photo, PhotoId, Place, PlaceId, TodoReason, Trip } from "./model";
import type { PhotoCoords } from "./photo-coords";
import { instantFromWallClock, resolveZone, type LocalTime, type WallClock, type Zone } from "./time";

/** What the photo provider read from one file. Nothing here has been decided yet. */
export interface PhotoReading {
  /** Identifies the content, so the same photo imported twice is recognised. */
  contentHash: string;
  /** The capture time as the camera's clock showed it, if the metadata had one. */
  capturedAt?: WallClock | undefined;
  /** The zone offset recorded with the capture time, if any. */
  offset?: Zone | undefined;
  coords: PhotoCoords;
  /** The zone at the photo's coordinates, looked up by the provider. */
  coordsZone?: Zone | undefined;
  /** The file's modification instant; stands in for a missing capture time. */
  modifiedAt: number;
}

/** What the trip holds before the import. */
export interface TripContents {
  trip: Trip;
  places: Place[];
  logs: Log[];
  photos: Photo[];
}

export interface ImportResult {
  /** What the import created. */
  places: Place[];
  logs: Log[];
  photos: Photo[];
  /**
   * Logs already in the trip that this import placed by estimate: logs an earlier import left on
   * the to-do list for having no place, whose missing neighbour this import brought.
   */
  updatedLogs: Log[];
  summary: {
    selected: number;
    /** New photos placed from their own coordinates. */
    placed: number;
    /** New photos without coordinates, placed from the photos around them. */
    estimated: number;
    /** New photos left without a place, on the to-do list. */
    toPlace: number;
    /** Photos already in the trip, or selected twice. */
    duplicates: number;
    /** Photos earlier imports left without a place that this one placed by estimate: `updatedLogs`. */
    estimatedEarlier: number;
  };
}

// TODO: first guesses, to tune on a real trip (spec/open-questions.md, "Close enough").
/** Consecutive photos this close in place and time are one visit. */
const VISIT_STEP_METERS = 50;
const VISIT_GAP_MS = 30 * 60_000;
/** A visit with a photo this close to an existing place is at that place. */
const NEARBY_METERS = 100;
/**
 * Neighbours at one place further apart than this may be a leaving and a coming back, as the
 * hotel in the morning and again at night, so nothing between them is estimated.
 */
const NEIGHBOURS_GAP_MS = 60 * 60_000;

/**
 * Creates a log per new photo and places it (spec/features/photo-import.md, "Placing photos"): a
 * visit at a time from the photos' own coordinates, then a photo without them from its
 * neighbours. `now` becomes each new log's creation time. New places are unnamed; matching them to
 * points of interest is the map provider's part.
 *
 * Identifiers come from the photo's content, and photos are handled in time order whatever order
 * they were selected in, so the same selection always gives the same result.
 */
export function importPhotos(contents: TripContents, readings: PhotoReading[], now: number): ImportResult {
  const { trip } = contents;
  const known = new Set(contents.photos.map((p) => p.contentHash));
  const fresh = new Map<string, PhotoReading>();
  for (const r of readings) if (!known.has(r.contentHash)) fresh.set(r.contentHash, r);

  const timed = [...fresh.values()]
    .map((reading) => ({ reading, time: timeOf(reading, trip.homeZone) }))
    .sort((a, b) => a.time.instant - b.time.instant || compare(a.reading.contentHash, b.reading.contentHash));

  const places: Place[] = [];
  const allPlaces = [...contents.places];
  const placeOf = new Map<string, Place>();
  for (const visit of visits(timed)) {
    const first = visit[0];
    if (!first) continue;
    let place = nearestToAny(allPlaces, visit);
    if (!place) {
      place = { id: `place-${first.hash}` as PlaceId, tripId: trip.id, lat: first.lat, lng: first.lng, source: "inferred" };
      places.push(place);
      allPlaces.push(place);
    }
    for (const p of visit) placeOf.set(p.hash, place);
  }

  const photos: Photo[] = [];
  const created: Log[] = [];
  for (const { reading, time } of timed) {
    const hash = reading.contentHash;
    const logId = `log-${hash}` as LogId;
    const placeId = placeOf.get(hash)?.id;
    created.push({ id: logId, tripId: trip.id, time, createdAt: now, ...(placeId && { placeId }) });
    photos.push({
      id: `photo-${hash}` as PhotoId,
      tripId: trip.id,
      logId,
      contentHash: hash,
      time,
      timeSource: reading.capturedAt ? "metadata" : "file",
      coords: reading.coords,
    });
  }

  // A time taken from the file is usually when it was copied, so such a log neither vouches for
  // a place nor is estimated from one.
  const fileTimed = new Set<LogId>([...contents.photos, ...photos].filter((p) => p.timeSource === "file").map((p) => p.logId));
  // New logs, and logs an earlier import left on the to-do list for having no place. A log the
  // user dealt with has no mark and is left alone (spec/concepts.md, "Invariants").
  const retried = contents.logs.filter((l) => l.todo?.includes("no-place"));
  const estimates = estimate([...contents.logs, ...created], [...retried, ...created], fileTimed);

  const logs = created.map((log): Log => {
    const placeId = estimates.get(log.id);
    if (placeId) return { ...log, placeId, estimated: "neighbours" };
    const todo: TodoReason[] = [...(log.placeId ? [] : ["no-place" as const]), ...(fileTimed.has(log.id) ? ["time-from-file" as const] : [])];
    return todo.length > 0 ? { ...log, todo } : log;
  });
  const updatedLogs = [...contents.logs]
    .sort(byTime)
    .flatMap((log): Log[] => {
      const placeId = estimates.get(log.id);
      if (!placeId) return [];
      const updated: Log = { ...log, placeId, estimated: "neighbours" };
      const rest = (log.todo ?? []).filter((r) => r !== "no-place");
      delete updated.todo;
      if (rest.length > 0) updated.todo = rest;
      return [updated];
    });

  return {
    places,
    logs,
    photos,
    updatedLogs,
    summary: {
      selected: readings.length,
      placed: logs.filter((l) => l.placeId && !l.estimated).length,
      estimated: logs.filter((l) => l.estimated).length,
      toPlace: logs.filter((l) => l.todo?.includes("no-place")).length,
      duplicates: readings.length - logs.length,
      estimatedEarlier: updatedLogs.length,
    },
  };
}

/**
 * The place each of `candidates` without one is estimated at, among `all` the trip's logs.
 *
 * The neighbours are the nearest logs before and after that vouch for their place, skipping the
 * rest, so a burst of photos without coordinates is judged as a whole. Estimated logs never vouch,
 * so the result does not depend on the order logs are estimated in.
 */
function estimate(all: Log[], candidates: Log[], fileTimed: Set<LogId>): Map<LogId, PlaceId> {
  const ordered = [...all].sort(byTime);
  const vouches = (l: Log) => l.placeId !== undefined && l.estimated === undefined && !fileTimed.has(l.id);
  const asked = new Set(candidates.map((l) => l.id));
  const result = new Map<LogId, PlaceId>();
  ordered.forEach((log, index) => {
    if (!asked.has(log.id) || log.placeId !== undefined || fileTimed.has(log.id)) return;
    const before = ordered.slice(0, index).reverse().find(vouches);
    const after = ordered.slice(index + 1).find(vouches);
    if (!before?.placeId || !after || before.placeId !== after.placeId) return;
    if (after.time.instant - before.time.instant > NEIGHBOURS_GAP_MS) return;
    result.set(log.id, before.placeId);
  });
  return result;
}

function timeOf(r: PhotoReading, homeZone: Zone): LocalTime {
  const { zone, zoneSource } = resolveZone({ metadata: r.offset, coordinates: r.coordsZone, trip: homeZone });
  const instant = r.capturedAt ? instantFromWallClock(r.capturedAt, zone) : r.modifiedAt;
  return { instant, zone, zoneSource };
}

interface Located {
  hash: string;
  instant: number;
  lat: number;
  lng: number;
}

/** Splits time-ordered photos with coordinates into visits, chaining from each photo to the next. */
function visits(timed: { reading: PhotoReading; time: LocalTime }[]): Located[][] {
  const result: Located[][] = [];
  let current: Located[] = [];
  for (const { reading, time } of timed) {
    if (reading.coords.kind !== "present") continue;
    const p = { hash: reading.contentHash, instant: time.instant, lat: reading.coords.lat, lng: reading.coords.lng };
    const last = current.at(-1);
    if (last && (p.instant - last.instant > VISIT_GAP_MS || distanceMeters(last.lat, last.lng, p.lat, p.lng) > VISIT_STEP_METERS)) {
      result.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length > 0) result.push(current);
  return result;
}

/** The existing place nearest to any photo of the visit, if within a short walk. */
function nearestToAny(places: Place[], visit: Located[]): Place | undefined {
  let best: { place: Place; meters: number } | undefined;
  for (const place of places) {
    const meters = Math.min(...visit.map((p) => distanceMeters(p.lat, p.lng, place.lat, place.lng)));
    if (meters > NEARBY_METERS) continue;
    if (!best || meters < best.meters || (meters === best.meters && place.id < best.place.id)) best = { place, meters };
  }
  return best?.place;
}

/** Great-circle distance (haversine). */
function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Orders logs by instant, then by creation, then by id, as the timeline does. */
function byTime(a: Log, b: Log): number {
  return a.time.instant - b.time.instant || a.createdAt - b.createdAt || compare(a.id, b.id);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
