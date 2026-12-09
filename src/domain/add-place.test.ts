import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addPlaceLog, defaultLogTime, matchingPlace, outsideTrip, type LocalTime, type Log, type LogId, type Photo, type PhotoId, type Place, type PlaceId, type TripContents, type TripId, type Zone,
} from "./index";

// spec/features/map.md, "Adding a place": the confirm step's date and time, the warning for a time
// outside the trip, the same place not added twice, and the hand-written log it adds. The screens
// are tested in tests/e2e/both-add-place.spec.ts; here are the rules with many cases.
//
// Signatures, exported from src/domain/index.ts:
//
//   // The instant the confirm step's date and time start at: `now` when it falls within the trip
//   // (its first log's day to its last's, each read in that log's own zone) or the trip has no
//   // logs; otherwise one minute after the current log ends (its last photo, else its own time).
//   function defaultLogTime(contents: TripContents, current: LogId | undefined, now: number): number
//
//   // How a time falls outside the trip, in whole days of local dates (each read in its own zone);
//   // undefined within the trip or when it has no logs.
//   function outsideTrip(contents: TripContents, time: LocalTime): { side: "after" | "before"; days: number } | undefined
//
//   interface PlaceCandidate { lat: number; lng: number; name?: string | undefined; providerId?: string | undefined; source: "search" | "manual" }
//
//   // The trip's place a candidate would use: one with its provider identifier ("id"), else the
//   // nearest within 25 m unless both have provider identifiers and they differ ("distance").
//   function matchingPlace(places: readonly Place[], candidate: PlaceCandidate): { place: Place; by: "id" | "distance" } | undefined
//
//   // Adds a hand-written log at the matching place, or at a new place made from the candidate
//   // (always new with `asNewPlace`, the confirm step's "Add as a new place").
//   function addPlaceLog(
//     contents: TripContents,
//     add: { place: PlaceCandidate; asNewPlace?: boolean; time: LocalTime },
//     ids: { place: PlaceId; log: LogId },
//     now: number,
//   ): { contents: TripContents; log: Log; place: Place }

const tripId = "trip-1" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const plus8: Zone = { kind: "offset", minutes: 480 };
const plus9: Zone = { kind: "offset", minutes: 540 };

/** An instant given as a wall clock at +09:00, "2026-10-22T09:00". */
const jst = (local: string) => Date.parse(`${local}:00+09:00`);
const at = (instant: number, zone: Zone = plus9): LocalTime => ({ instant, zone, zoneSource: "metadata" });

function log(id: string, time: LocalTime, placeId?: string): Log {
  return { id: id as LogId, tripId, time, createdAt: 0, ...(placeId === undefined ? {} : { placeId: placeId as PlaceId }) };
}

function photo(id: string, logId: string, instant: number): Photo {
  return {
    id: id as PhotoId,
    tripId,
    logId: logId as LogId,
    contentHash: id.padEnd(64, "0"),
    time: at(instant),
    timeSource: "metadata",
    coords: { kind: "absent" },
  };
}

function trip(logs: Log[], photos: Photo[] = [], places: Place[] = []): TripContents {
  return { trip: { id: tripId, name: "Japan", homeZone: tokyo }, places, logs, photos };
}

function place(id: string, lat: number, lng: number, extra: Partial<Place> = {}): Place {
  return { id: id as PlaceId, tripId, lat, lng, name: id, source: "inferred", ...extra };
}

// Two days, 22 and 24 October 2026 at +09:00.
const first = log("first", at(jst("2026-10-22T09:00")));
const last = log("last", at(jst("2026-10-24T18:00")));
const span = trip([first, last]);

describe("defaultLogTime", () => {
  it("is now for a trip with no logs", () => {
    const now = jst("2027-03-01T12:00");
    expect(defaultLogTime(trip([]), undefined, now)).toBe(now);
  });

  it.each([
    ["between its days", "2026-10-23T12:00"],
    ["on its first day, before its first log", "2026-10-22T07:00"],
    ["on its last day, after its last log", "2026-10-24T23:50"],
  ])("is now when now falls within the trip, %s", (_, local) => {
    expect(defaultLogTime(span, first.id, jst(local))).toBe(jst(local));
  });

  it("is a minute after the current log's own time once the trip is over, as when adding after coming home", () => {
    expect(defaultLogTime(span, first.id, jst("2026-10-30T20:00"))).toBe(jst("2026-10-22T09:01"));
  });

  it("is a minute after the current log, not the last one", () => {
    expect(defaultLogTime(span, last.id, jst("2026-10-30T20:00"))).toBe(jst("2026-10-24T18:01"));
  });

  it("is a minute after the current log's last photo, whatever order the photos are in", () => {
    const visit = log("visit", at(jst("2026-10-22T09:00")));
    const photos = [photo("a", "visit", jst("2026-10-22T09:00")), photo("c", "visit", jst("2026-10-22T09:40")), photo("b", "visit", jst("2026-10-22T09:20"))];
    expect(defaultLogTime(trip([visit, last], photos), visit.id, jst("2026-11-02T08:00"))).toBe(jst("2026-10-22T09:41"));
  });

  it("is a minute after the current log when now is before the trip", () => {
    expect(defaultLogTime(span, first.id, jst("2026-10-01T10:00"))).toBe(jst("2026-10-22T09:01"));
  });

  // The trip's last day ends at midnight in its last log's own zone, not in UTC or the device's.
  it("reads the last day in its log's own zone", () => {
    const late = log("late", at(jst("2026-10-24T23:30")));
    const contents = trip([first, late]);
    expect(defaultLogTime(contents, late.id, jst("2026-10-24T23:50"))).toBe(jst("2026-10-24T23:50"));
    expect(defaultLogTime(contents, late.id, jst("2026-10-25T00:30"))).toBe(jst("2026-10-24T23:31"));
  });
});

describe("outsideTrip", () => {
  it("says nothing for a trip with no logs", () => {
    expect(outsideTrip(trip([]), at(jst("2030-01-01T00:00")))).toBeUndefined();
  });

  it.each([
    ["between its days", "2026-10-23T12:00"],
    ["on its first day, before its first log", "2026-10-22T00:00"],
    ["on its last day, after its last log", "2026-10-24T23:59"],
  ])("says nothing for a time %s", (_, local) => {
    expect(outsideTrip(span, at(jst(local)))).toBeUndefined();
  });

  it.each([
    ["2026-10-25T00:00", 1],
    ["2026-10-27T15:00", 3],
  ])("counts the days after the last day (%s)", (local, days) => {
    expect(outsideTrip(span, at(jst(local)))).toEqual({ side: "after", days });
  });

  it.each([
    ["2026-10-21T23:59", 1],
    ["2026-10-19T08:00", 3],
  ])("counts the days before Day 1 (%s)", (local, days) => {
    expect(outsideTrip(span, at(jst(local)))).toEqual({ side: "before", days });
  });

  // spec/concepts.md, "Log": a log's day is its time read in its own zone.
  it("reads the new time's date in its own zone", () => {
    // 15:30 UTC on 24 October: still the 24th at +08:00, already the 25th at +09:00.
    const instant = Date.UTC(2026, 9, 24, 15, 30);
    expect(outsideTrip(span, at(instant, plus8))).toBeUndefined();
    expect(outsideTrip(span, at(instant, plus9))).toEqual({ side: "after", days: 1 });
  });
});

// At latitude 35, 0.0001° of latitude is about 11 m.
const hotel = place("hotel", 35.0, 135.7, { name: "Hotel", source: "manual" });
const shop = place("shop", 35.01, 135.71, { name: "Shop", providerId: "osm:N100", source: "search" });
const kiyomizu = place("kiyomizu", 34.9952, 135.7856, { name: "Kiyomizu-dera", providerId: "osm:W336641107", source: "search" });

describe("matchingPlace", () => {
  it("uses the place with the same provider identifier, however far its point", () => {
    expect(matchingPlace([hotel, kiyomizu], { lat: 34.994303, lng: 135.7844389, name: "清水寺", providerId: "osm:W336641107", source: "search" })).toEqual({
      place: kiyomizu,
      by: "id",
    });
  });

  it("uses a place within 25 m", () => {
    expect(matchingPlace([hotel, kiyomizu], { lat: 35.00018, lng: 135.7, source: "manual" })).toEqual({ place: hotel, by: "distance" });
  });

  it("uses a place within 25 m that has no provider identifier for a searched result", () => {
    expect(matchingPlace([hotel], { lat: 35.0001, lng: 135.7, name: "Café", providerId: "osm:N7", source: "search" })).toEqual({ place: hotel, by: "distance" });
  });

  it("uses no place 30 m away", () => {
    expect(matchingPlace([hotel], { lat: 35.00027, lng: 135.7, source: "manual" })).toBeUndefined();
  });

  it("uses the nearest of two places within 25 m", () => {
    const near = place("near", 35.00005, 135.7);
    expect(matchingPlace([hotel, near], { lat: 35.00008, lng: 135.7, source: "manual" })?.place).toEqual(near);
    expect(matchingPlace([near, hotel], { lat: 35.00001, lng: 135.7, source: "manual" })?.place).toEqual(hotel);
  });

  // "... unless both have provider identifiers and they differ, which makes them two places."
  it("does not use a place within 25 m whose provider identifier differs", () => {
    expect(matchingPlace([shop], { lat: 35.0101, lng: 135.71, name: "Coffee", providerId: "osm:N200", source: "search" })).toBeUndefined();
  });

  it("uses a place with a provider identifier within 25 m of a point with none", () => {
    expect(matchingPlace([shop], { lat: 35.0101, lng: 135.71, source: "manual" })).toEqual({ place: shop, by: "distance" });
  });
});

describe("addPlaceLog", () => {
  const ids = { place: "new-place" as PlaceId, log: "new-log" as LogId };
  const now = Date.UTC(2026, 10, 2, 8, 0);
  const time: LocalTime = { instant: jst("2026-10-23T14:30"), zone: tokyo, zoneSource: "coordinates" };
  const before = trip([log("first", at(jst("2026-10-22T09:00")), "hotel")], [], [hotel, kiyomizu]);

  it("adds a new place and a hand-written log there: no photos, no to-do mark", () => {
    const result = addPlaceLog(before, { place: { lat: 34.9671, lng: 135.7727, name: "Fushimi Inari", providerId: "osm:W1", source: "search" }, time }, ids, now);

    expect(result.place).toEqual({ id: ids.place, tripId, lat: 34.9671, lng: 135.7727, name: "Fushimi Inari", providerId: "osm:W1", source: "search" });
    expect(result.log).toEqual({ id: ids.log, tripId, time, createdAt: now, placeId: ids.place });
    expect(result.contents.places).toEqual([...before.places, result.place]);
    expect(result.contents.logs).toContainEqual(result.log);
    expect(result.contents.logs).toHaveLength(2);
    expect(result.contents.photos).toEqual([]);
  });

  it("leaves a place read from a link or coordinates hand-placed, with no provider identifier", () => {
    const result = addPlaceLog(before, { place: { lat: 34.9671, lng: 135.7727, source: "manual" }, time }, ids, now);
    expect(result.place).toEqual({ id: ids.place, tripId, lat: 34.9671, lng: 135.7727, source: "manual" });
  });

  it("leaves a place unnamed when its name is left empty", () => {
    const result = addPlaceLog(before, { place: { lat: 34.9671, lng: 135.7727, name: "", source: "manual" }, time }, ids, now);
    expect(result.place.name).toBeUndefined();
  });

  it("uses the place with the same provider identifier, keeping its name and point", () => {
    const result = addPlaceLog(before, { place: { lat: 34.994303, lng: 135.7844389, name: "清水寺", providerId: "osm:W336641107", source: "search" }, time }, ids, now);
    expect(result.place).toEqual(kiyomizu);
    expect(result.log.placeId).toBe(kiyomizu.id);
    expect(result.contents.places).toEqual(before.places);
  });

  it("uses a place within 25 m", () => {
    const result = addPlaceLog(before, { place: { lat: 35.0001, lng: 135.7, source: "manual" }, time }, ids, now);
    expect(result.place).toEqual(hotel);
    expect(result.contents.places).toEqual(before.places);
  });

  // The confirm step's "Add as a new place", for the shop next door to a hotel the trip has.
  it("adds a new place beside a place within 25 m when asked", () => {
    const result = addPlaceLog(before, { place: { lat: 35.0001, lng: 135.7, name: "Shop next door", source: "manual" }, asNewPlace: true, time }, ids, now);
    expect(result.place).toMatchObject({ id: ids.place, name: "Shop next door" });
    expect(result.contents.places).toHaveLength(before.places.length + 1);
  });

  it("keeps every other record of the trip as it was", () => {
    const withPhoto = { ...before, photos: [photo("p", "first", jst("2026-10-22T09:00"))] };
    const result = addPlaceLog(withPhoto, { place: { lat: 34.9671, lng: 135.7727, source: "manual" }, time }, ids, now);
    expect(result.contents.trip).toBe(withPhoto.trip);
    for (const l of withPhoto.logs) expect(result.contents.logs).toContain(l);
    for (const p of withPhoto.places) expect(result.contents.places).toContain(p);
    expect(result.contents.photos).toEqual(withPhoto.photos);
  });

  it("always adds exactly one log, at a place of the trip, and at most one place", () => {
    const candidate = fc.record({
      lat: fc.integer({ min: -500, max: 500 }).map((n) => 35 + n / 100_000),
      lng: fc.integer({ min: -500, max: 500 }).map((n) => 135.7 + n / 100_000),
      providerId: fc.option(fc.constantFrom("osm:N1", "osm:N2", "osm:W336641107"), { nil: undefined }),
    });
    fc.assert(
      fc.property(candidate, fc.boolean(), ({ lat, lng, providerId }, asNewPlace) => {
        const result = addPlaceLog(before, { place: { lat, lng, providerId, source: providerId === undefined ? "manual" : "search" }, asNewPlace, time }, ids, now);
        expect(result.contents.logs).toHaveLength(before.logs.length + 1);
        expect(result.contents.places.length - before.places.length).toBeLessThanOrEqual(1);
        expect(result.contents.places.map((p) => p.id)).toContain(result.log.placeId);
        expect(result.log).toMatchObject({ time, createdAt: now });
        expect(result.log).not.toHaveProperty("todo");
      }),
    );
  });
});
