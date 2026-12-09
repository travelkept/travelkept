/**
 * Adding a place by hand (spec/features/map.md, "Adding a place"): when the confirm step's time
 * starts, how a chosen time falls outside the trip, which of the trip's places a result is, and
 * the hand-written log confirming adds.
 */
import { distanceMeters } from "./distance";
import type { TripContents } from "./import";
import type { Log, LogId, Place, PlaceId } from "./model";
import { localDate, type LocalDate, type LocalTime } from "./time";

/** A place as a search result, a link or coordinates give it, before it is one of the trip's. */
export interface PlaceCandidate {
  lat: number;
  lng: number;
  name?: string | undefined;
  /** The search provider's identifier, for a search result. */
  providerId?: string | undefined;
  /** "search" for a search result; "manual" for a point the user chose, from a link or coordinates. */
  source: "search" | "manual";
}

const MINUTE = 60_000;
const DAY = 86_400_000;

/** A point this close to one of the trip's places is that place: the user picked this exact point. */
const SAME_PLACE_METERS = 25;

const daysBetween = (from: LocalDate, to: LocalDate) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** The trip's first and last logs by time, whose own days are the trip's first and last. */
function ends(logs: readonly Log[]): { first: Log; last: Log } | undefined {
  let first: Log | undefined, last: Log | undefined;
  for (const log of logs) {
    if (!first || log.time.instant < first.time.instant) first = log;
    if (!last || log.time.instant > last.time.instant) last = log;
  }
  return first && last ? { first, last } : undefined;
}

/**
 * How `time` falls outside the trip, in whole days of local dates: after its last day or before
 * Day 1. The trip's ends are read in their own logs' zones, the time in its own.
 */
export function outsideTrip(contents: TripContents, time: LocalTime): { side: "after" | "before"; days: number } | undefined {
  const span = ends(contents.logs);
  if (!span) return undefined;
  const date = localDate(time);
  const [first, last] = [localDate(span.first.time), localDate(span.last.time)];
  if (date > last) return { side: "after", days: daysBetween(last, date) };
  if (date < first) return { side: "before", days: daysBetween(date, first) };
  return undefined;
}

/**
 * The instant the confirm step's date and time start at: `now` when it falls within the trip,
 * or the trip has no logs. Otherwise, as when adding a place after coming home, one minute after
 * the current log ends, so the new log lands on the day the user is looking at without falling
 * inside that visit. With no current log, such as one no longer in the trip, it is `now` too.
 */
export function defaultLogTime(contents: TripContents, current: LogId | undefined, now: number): number {
  const span = ends(contents.logs);
  if (!span) return now;
  const within = localDate({ ...span.first.time, instant: now }) >= localDate(span.first.time)
    && localDate({ ...span.last.time, instant: now }) <= localDate(span.last.time);
  const log = contents.logs.find((l) => l.id === current);
  if (within || !log) return now;
  const end = Math.max(log.time.instant, ...contents.photos.filter((p) => p.logId === log.id).map((p) => p.time.instant));
  return end + MINUTE;
}

/**
 * The trip's place a candidate is: the one with its provider identifier, else the nearest within
 * SAME_PLACE_METERS, unless both have provider identifiers and they differ, which makes them two
 * places (a shop next door to a hotel).
 */
export function matchingPlace(places: readonly Place[], candidate: PlaceCandidate): { place: Place; by: "id" | "distance" } | undefined {
  const sameId = candidate.providerId === undefined ? undefined : places.find((p) => p.providerId === candidate.providerId);
  if (sameId) return { place: sameId, by: "id" };
  let nearest: { place: Place; meters: number } | undefined;
  for (const place of places) {
    if (place.providerId !== undefined && candidate.providerId !== undefined) continue;
    const meters = distanceMeters(candidate.lat, candidate.lng, place.lat, place.lng);
    if (meters <= SAME_PLACE_METERS && (!nearest || meters < nearest.meters)) nearest = { place, meters };
  }
  return nearest && { place: nearest.place, by: "distance" };
}

/**
 * Adds a hand-written log, with no photos and no to-do mark, at the place the candidate matches,
 * or at a new place made from it (always new with `asNewPlace`, the confirm step's "Add as a new
 * place"). An empty name leaves the new place unnamed. `now` is the log's creation time.
 */
export function addPlaceLog(
  contents: TripContents,
  add: { place: PlaceCandidate; asNewPlace?: boolean | undefined; time: LocalTime },
  ids: { place: PlaceId; log: LogId },
  now: number,
): { contents: TripContents; log: Log; place: Place } {
  const tripId = contents.trip.id;
  const { lat, lng, name, providerId, source } = add.place;
  const existing = add.asNewPlace === true ? undefined : matchingPlace(contents.places, add.place)?.place;
  const place: Place = existing ?? {
    id: ids.place,
    tripId,
    lat,
    lng,
    ...(name ? { name } : {}),
    ...(providerId !== undefined && { providerId }),
    source,
  };
  const log: Log = { id: ids.log, tripId, time: add.time, createdAt: now, placeId: place.id };
  return {
    contents: { ...contents, places: existing ? contents.places : [...contents.places, place], logs: [...contents.logs, log] },
    log,
    place,
  };
}
