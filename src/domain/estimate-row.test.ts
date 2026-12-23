import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  estimateRowPlaceToName,
  instantFromWallClock,
  markNoNameNeeded,
  nameFromCandidate,
  placesToName,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type PoiCandidate,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// Whether a log's "Estimated place" row offers the naming of its place:
// spec/features/photo-import.md, "Dealing with the to-do list", "Estimated place", "Naming from
// the row": "When the log's place is on 'Name places' (it has no name and the user has not said it
// needs none) and the log counts for it (it holds photos and has no title of its own) ... A log
// with a title of its own, or at a place that has a name or needs none, shows 'Confirm <place>'
// alone." What a user sees of it is in tests/e2e/both-estimated-names.spec.ts and
// tests/e2e/both-location-history.spec.ts.
//
// Signature, exported from src/domain/index.ts:
//
//   function estimateRowPlaceToName(contents: TripContents, logId: LogId): Place | undefined
//     // the log's place when the row offers its naming, otherwise undefined

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;
const at = (hour: number) => ({
  instant: instantFromWallClock({ year: 2026, month: 12, day: 1, hour, minute: 0, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});

const palace = { lat: 39.9163, lng: 116.3972 };
const temple: PoiCandidate = { name: "Hall of Supreme Harmony", tag: "historic=building", distanceMeters: 12, providerId: "osm:W1" };

const place = (id: string, fields: Partial<Place> = {}): Place => ({ id: id as PlaceId, tripId, ...palace, source: "inferred", ...fields });
const log = (id: string, hour: number, fields: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: at(hour), createdAt: 0, ...fields });
let photoCount = 0;
const photo = (logId: string, hour: number, fields: Partial<Photo> = {}): Photo => {
  photoCount += 1;
  return {
    id: `photo-${String(photoCount)}` as PhotoId,
    tripId,
    logId: logId as LogId,
    contentHash: String(photoCount).padStart(64, "0"),
    time: at(hour),
    timeSource: "metadata",
    coords: { kind: "absent" },
    estimated: "history",
    ...fields,
  };
};
const unplacedPhoto = (logId: string, hour: number): Photo => {
  const unplaced = photo(logId, hour);
  delete unplaced.estimated;
  return unplaced;
};
const trip = (places: Place[], logs: Log[], photos: Photo[]): TripContents => ({
  trip: { id: tripId, name: "Beijing", homeZone: { kind: "iana", name: "Asia/Shanghai" } },
  places,
  logs,
  photos,
});

const unnamed = place("p1", { candidates: [temple] });
const estimatedAt = (fields: Partial<Log> = {}, p: Place = unnamed) => trip([p], [log("l1", 10, { placeId: p.id, ...fields })], [photo("l1", 10)]);

describe("estimateRowPlaceToName", () => {
  it("gives the place of an untitled log holding photos at a place on Name places", () => {
    const c = estimatedAt();
    expect(estimateRowPlaceToName(c, "l1" as LogId)?.id).toBe(unnamed.id);
  });

  it("gives the place while it awaits a lookup, before any candidate is known", () => {
    const owed = place("p1", { lookUp: true });
    expect(estimateRowPlaceToName(estimatedAt({}, owed), "l1" as LogId)?.id).toBe(owed.id);
  });

  it("gives the place when the lookup found nothing, so the row says so", () => {
    const empty = place("p1", { candidates: [] });
    expect(estimateRowPlaceToName(estimatedAt({}, empty), "l1" as LogId)?.id).toBe(empty.id);
  });

  it("gives nothing for a log with a title of its own", () => {
    expect(estimateRowPlaceToName(estimatedAt({ title: "Morning walk" }), "l1" as LogId)).toBeUndefined();
  });

  it("gives nothing for a log at a place the user said needs no name", () => {
    const c = markNoNameNeeded(estimatedAt(), unnamed.id);
    expect(estimateRowPlaceToName(c, "l1" as LogId)).toBeUndefined();
  });

  it("gives nothing for a log at a named place", () => {
    expect(estimateRowPlaceToName(estimatedAt({}, place("p1", { name: "Forbidden City" })), "l1" as LogId)).toBeUndefined();
  });

  it("gives nothing once a candidate names the place", () => {
    const c = nameFromCandidate(estimatedAt(), unnamed.id, temple.providerId);
    expect(estimateRowPlaceToName(c, "l1" as LogId)).toBeUndefined();
  });

  it("gives nothing for a log holding no photos", () => {
    const c = trip([unnamed], [log("l1", 10, { placeId: unnamed.id })], []);
    expect(estimateRowPlaceToName(c, "l1" as LogId)).toBeUndefined();
  });

  it("gives nothing for a log with no place", () => {
    const c = trip([unnamed], [log("l1", 10, { todo: ["no-place"] })], [unplacedPhoto("l1", 10)]);
    expect(estimateRowPlaceToName(c, "l1" as LogId)).toBeUndefined();
  });

  it("gives nothing for a log the trip does not hold", () => {
    expect(estimateRowPlaceToName(estimatedAt(), "gone" as LogId)).toBeUndefined();
  });

  // "several estimated logs at one place each offer it"
  it("gives the place for each of several estimated logs at one place", () => {
    const c = trip([unnamed], [log("l1", 9, { placeId: unnamed.id }), log("l2", 15, { placeId: unnamed.id })], [photo("l1", 9), photo("l2", 15)]);
    expect(estimateRowPlaceToName(c, "l1" as LogId)?.id).toBe(unnamed.id);
    expect(estimateRowPlaceToName(c, "l2" as LogId)?.id).toBe(unnamed.id);
  });

  it("gives the place for an untitled log even when another log at it has a title", () => {
    const c = trip([unnamed], [log("l1", 9, { placeId: unnamed.id, title: "Gate" }), log("l2", 15, { placeId: unnamed.id })], [photo("l1", 9), photo("l2", 15)]);
    expect(estimateRowPlaceToName(c, "l1" as LogId)).toBeUndefined();
    expect(estimateRowPlaceToName(c, "l2" as LogId)?.id).toBe(unnamed.id);
  });

  // The row offers the naming exactly when its place is on "Name places" and the log counts.
  it("offers a place only when it is on Name places and the log has photos and no title", () => {
    fc.assert(
      fc.property(
        fc.record({
          name: fc.option(fc.constantFrom("Forbidden City", ""), { nil: undefined }),
          noNameNeeded: fc.boolean(),
          title: fc.option(fc.constantFrom("Gate", ""), { nil: undefined }),
          photos: fc.nat({ max: 2 }),
          hasPlace: fc.boolean(),
        }),
        ({ name, noNameNeeded, title, photos, hasPlace }) => {
          const p = place("p1", { ...(name !== undefined && { name }), ...(noNameNeeded && { noNameNeeded: true as const }) });
          const fields: Partial<Log> = hasPlace ? { placeId: p.id } : { todo: ["no-place"] };
          if (title) fields.title = title;
          const c = trip([p], [log("l1", 10, fields)], Array.from({ length: photos }, () => photo("l1", 10)));
          const offered = estimateRowPlaceToName(c, "l1" as LogId);
          const expected = hasPlace && photos > 0 && !title && placesToName(c).some((q) => q.id === p.id);
          expect(offered?.id).toBe(expected ? p.id : undefined);
        },
      ),
    );
  });
});
