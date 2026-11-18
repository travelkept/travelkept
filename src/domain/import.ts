/**
 * Turning selected photos into logs and places (spec/features/photo-import.md). Reading the files
 * is the photo provider's job; this decides what the readings mean.
 */
import type { Log, LogId, Photo, PhotoId, Place, PlaceId, Trip } from "./model";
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

/** Why a log is in the review list. */
export type ReviewReason = "no-coordinates" | "location-stripped" | "time-from-file" | "inferred-place";

export interface ReviewItem {
  logId: LogId;
  reasons: ReviewReason[];
  /** For a log without a place: the place shared by the logs just before and after it. */
  suggestedPlaceId?: PlaceId;
}

export interface ImportResult {
  /** Only what the import created; the trip's existing contents are untouched. */
  places: Place[];
  logs: Log[];
  photos: Photo[];
  review: ReviewItem[];
  summary: {
    selected: number;
    duplicates: number;
    placed: number;
    /** A capture time but no usable coordinates. */
    timeOnly: number;
    /** Neither a capture time nor usable coordinates. */
    noMetadata: number;
  };
}

/** Photos closer than this to a place belong to it: a short walk keeps one landmark one marker. */
const NEARBY_METERS = 200;

/**
 * Creates a log per new photo and places it. `now` becomes each new log's creation time.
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
  const logs: Log[] = [];
  const photos: Photo[] = [];
  const reasons = new Map<LogId, ReviewReason[]>();
  const allPlaces = [...contents.places];

  for (const { reading, time } of timed) {
    const hash = reading.contentHash;
    const logId = `log-${hash}` as LogId;
    const why: ReviewReason[] = [];
    let placeId: PlaceId | undefined;

    switch (reading.coords.kind) {
      case "present": {
        const { lat, lng } = reading.coords;
        let place = nearest(allPlaces, lat, lng);
        if (!place) {
          // Named later by reverse geocoding, which is a provider's job.
          place = { id: `place-${hash}` as PlaceId, tripId: trip.id, lat, lng, source: "inferred" };
          places.push(place);
          allPlaces.push(place);
        }
        placeId = place.id;
        if (place.source === "inferred") why.push("inferred-place");
        break;
      }
      case "absent":
        why.push("no-coordinates");
        break;
      case "stripped":
        why.push("location-stripped");
        break;
    }
    if (!reading.capturedAt) why.push("time-from-file");

    logs.push({ id: logId, tripId: trip.id, time, createdAt: now, ...(placeId && { placeId }) });
    photos.push({
      id: `photo-${hash}` as PhotoId,
      tripId: trip.id,
      logId,
      contentHash: hash,
      time,
      timeSource: reading.capturedAt ? "metadata" : "file",
      coords: reading.coords,
    });
    if (why.length > 0) reasons.set(logId, why);
  }

  const ordered = [...contents.logs, ...logs].sort(
    (a, b) => a.time.instant - b.time.instant || a.createdAt - b.createdAt || compare(a.id, b.id),
  );
  const review = logs.flatMap((log): ReviewItem[] => {
    const why = reasons.get(log.id);
    if (!why) return [];
    const suggested = log.placeId ? undefined : neighborsPlace(ordered, ordered.indexOf(log));
    return [{ logId: log.id, reasons: why, ...(suggested && { suggestedPlaceId: suggested }) }];
  });

  const noTime = new Set(timed.filter((t) => !t.reading.capturedAt).map((t) => `log-${t.reading.contentHash}`));
  const unplaced = logs.filter((l) => !l.placeId);
  return {
    places,
    logs,
    photos,
    review,
    summary: {
      selected: readings.length,
      duplicates: readings.length - logs.length,
      placed: logs.length - unplaced.length,
      timeOnly: unplaced.filter((l) => !noTime.has(l.id)).length,
      noMetadata: unplaced.filter((l) => noTime.has(l.id)).length,
    },
  };
}

function timeOf(r: PhotoReading, homeZone: Zone): LocalTime {
  const { zone, zoneSource } = resolveZone({ metadata: r.offset, coordinates: r.coordsZone, trip: homeZone });
  const instant = r.capturedAt ? instantFromWallClock(r.capturedAt, zone) : r.modifiedAt;
  return { instant, zone, zoneSource };
}

function nearest(places: Place[], lat: number, lng: number): Place | undefined {
  let best: { place: Place; meters: number } | undefined;
  for (const place of places) {
    const meters = distanceMeters(lat, lng, place.lat, place.lng);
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

/** The place of the logs on both sides of `index`, when both have one and it is the same. */
function neighborsPlace(ordered: Log[], index: number): PlaceId | undefined {
  const before = ordered[index - 1]?.placeId;
  const after = ordered[index + 1]?.placeId;
  return before && before === after ? before : undefined;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
