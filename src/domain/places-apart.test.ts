import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyLookups,
  clearNearest,
  importPhotos,
  instantFromWallClock,
  joinPlaces,
  keepApart,
  knownNearest,
  placesToCheck,
  splitApart,
  type ImportResult,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type PhotoReading,
  type Place,
  type PlaceId,
  type PoiCandidate,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// Places a short walk apart: spec/features/photo-import.md, "Placing photos" ("Places a short walk
// apart", and the naming exception under "The app names no place on its own"), "Dealing with the
// to-do list", "Places to check" (Keep apart, Same place); spec/concepts.md, "Invariants" (a Same
// place is a merge the user confirmed; no photo is dropped); spec/trip-format.md, `apartFrom`.
// What a user sees of them is in tests/e2e/both-places-apart.spec.ts; the asks an import makes for
// them are in tests/run-import.test.ts.
//
// Results are compared by structure (which photos share a log, which place a log is at), never by
// the identifiers made up, except those the tests hand in through `newPlaceId` and `newLogId`.

const tripId = "trip-1" as TripId;
const plus9: Zone = { kind: "offset", minutes: 540 };
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const empty: TripContents = { trip: { id: tripId, name: "Kyoto", homeZone: tokyo }, places: [], logs: [], photos: [] };
const NOW = 1_000;

// ---- Points: Arashiyama's café and its station 67 m north; a bridge about 1 km south; Kibune's
// shrine and a point in its grounds 56 m north (as in scripts/make-photo-fixtures.mjs).
type Point = { lat: number; lng: number };
const cafe: Point = { lat: 35 + 51 / 3600, lng: 135 + 40 / 60 + 39 / 3600 };
const station: Point = { lat: 35 + 53.17 / 3600, lng: cafe.lng };
const bridge: Point = { lat: cafe.lat - 0.009, lng: cafe.lng };
const shrine: Point = { lat: 35 + 7 / 60 + 18 / 3600, lng: 135 + 45 / 60 + 47 / 3600 };
const upper: Point = { lat: shrine.lat + 1.81 / 3600, lng: shrine.lng };

// ---- What the points-of-interest service finds near them.
const poi = (name: string, tag: string, providerId: string) => (distanceMeters: number): PoiCandidate => ({ name, tag, distanceMeters, providerId });
const arabica = poi("% Arabica Kyoto Arashiyama", "amenity=cafe", "osm:N5001");
const ekimae = poi("嵐山駅", "railway=station", "osm:N5002");
const giftShop = poi("Arashiyama Gift Shop", "shop=gift", "osm:N5004");
const kibune = poi("Kibune Shrine", "amenity=place_of_worship", "osm:W5003");
/** Near the café: the café alone within 30 m, the station farther. */
const cafeSide = [arabica(6), ekimae(61)];
/** Near the station: the station alone within 30 m, the café farther. */
const stationSide = [ekimae(4), arabica(63)];
/** A busy street: two within 30 m of the station's point. */
const busySide = [ekimae(4), giftShop(18), arabica(63)];

// ---- Readings, as the photo provider gives them.
const wall = (day: number, hour: number, minute: number) => ({ year: 2026, month: 10, day, hour, minute, second: 0 });
const instantAt = (day: number, hour: number, minute: number) => instantFromWallClock(wall(day, hour, minute), plus9);
const timeAt = (day: number, hour: number, minute: number) => ({ instant: instantAt(day, hour, minute), zone: plus9, zoneSource: "metadata" as const });
function reading(hash: string, day: number, hour: number, minute: number, at: Point | "absent"): PhotoReading {
  return {
    contentHash: hash.padEnd(64, "0"),
    capturedAt: wall(day, hour, minute),
    offset: plus9,
    coords: at === "absent" ? { kind: "absent" } : { kind: "present", ...at },
    modifiedAt: 0,
  };
}

/** Identifiers handed to splitApart, counted from 1 in each test. */
function ids() {
  let places = 0;
  let logs = 0;
  return {
    place: () => `apart-place-${String(++places)}` as PlaceId,
    log: () => `apart-log-${String(++logs)}` as LogId,
  };
}

const photoBy = (c: TripContents, hash: string): Photo => {
  const p = c.photos.find((x) => x.contentHash === hash.padEnd(64, "0"));
  if (!p) throw new Error(`no photo ${hash}`);
  return p;
};
const logBy = (c: TripContents, hash: string): Log => {
  const id = photoBy(c, hash).logId;
  const log = c.logs.find((l) => l.id === id);
  if (!log) throw new Error(`photo ${hash} is in a log that is not in the trip`);
  return log;
};
const placeOf = (c: TripContents, hash: string): Place | undefined => c.places.find((p) => p.id === logBy(c, hash).placeId);
const together = (c: TripContents, ...hashes: string[]) => new Set(hashes.map((h) => photoBy(c, h).logId)).size === 1;
const near = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lng - b.lng) < 1e-7;

/** Every photo is still in the trip, with its time, coordinates and mark, in a log the trip holds. */
function expectNoPhotoLost(before: TripContents, after: TripContents) {
  const strip = (p: Photo) => ({ ...p, logId: undefined });
  expect(after.photos.map(strip).sort((a, b) => a.id.localeCompare(b.id))).toEqual(before.photos.map(strip).sort((a, b) => a.id.localeCompare(b.id)));
  for (const p of after.photos) expect(after.logs.some((l) => l.id === p.logId), `photo ${p.id}'s log is in the trip`).toBe(true);
}

/** The place an import made for the photo `hash`. */
function madePlace(r: ImportResult, hash: string): Place {
  const p = placeOf(r.contents, hash);
  if (!p) throw new Error(`photo ${hash} has no place`);
  return p;
}

/**
 * The import's second change, as src/ui/run-import.ts makes it: the new places take what was found
 * for them (`applyLookups`), then the visits put at an existing place are kept apart where the
 * answers say so.
 */
function named(r: ImportResult, joinAnswers: (readonly PoiCandidate[] | undefined)[], placeAnswers: [PlaceId, readonly PoiCandidate[]][], made: PlaceId[] = []) {
  const forMade = new Map(placeAnswers.filter(([id]) => made.includes(id)));
  const withNames = applyLookups(r.contents, forMade);
  const joins = new Map(joinAnswers.flatMap((a, i): [number, readonly PoiCandidate[]][] => (a === undefined ? [] : [[i, a]])));
  const n = ids();
  return splitApart(withNames, r.joins, { joins, places: new Map(placeAnswers) }, n.place, n.log);
}

// ---- Arashiyama: the café at 10:20 and 10:31, the station at 16:57, all in one import.
const arashiyamaReadings = [reading("c1", 5, 10, 20, cafe), reading("c2", 5, 10, 31, cafe), reading("s1", 5, 16, 57, station)];
const arashiyama = () => importPhotos(empty, arashiyamaReadings, NOW);

describe("clearNearest: the one point of interest within 30 m of a point", () => {
  it("is the only candidate within 30 m, whatever is farther", () => {
    expect(clearNearest(cafeSide)).toEqual(arabica(6));
    expect(clearNearest(stationSide)).toEqual(ekimae(4));
  });

  it("is none when nothing was found", () => {
    expect(clearNearest([])).toBeUndefined();
  });

  it("is none when two or more are within 30 m, as on a busy street", () => {
    expect(clearNearest(busySide)).toBeUndefined();
  });

  it("is none when the only candidates are all farther than 30 m", () => {
    expect(clearNearest([arabica(31), ekimae(61)])).toBeUndefined();
  });

  it("counts one at exactly 30 m as within, and at 0 m, inside its area, too", () => {
    expect(clearNearest([arabica(30), ekimae(61)])).toEqual(arabica(30));
    expect(clearNearest([kibune(0)])).toEqual(kibune(0));
  });

  it("does not depend on the order the candidates come in", () => {
    const pool = [arabica, ekimae, giftShop, kibune];
    fc.assert(
      fc.property(fc.subarray(pool), fc.array(fc.integer({ min: 0, max: 75 }), { minLength: 4, maxLength: 4 }), (chosen, distances) => {
        const found = chosen.map((make, i) => make(distances[i] ?? 0));
        const within = found.filter((c) => c.distanceMeters <= 30);
        const expected = within.length === 1 ? within[0] : undefined;
        expect(clearNearest(found)).toEqual(expected);
        expect(clearNearest([...found].reverse())).toEqual(expected);
      }),
    );
  });
});

// "It is known from the place's provider identifier, when it has one ..., or from the candidates an
// unnamed place keeps. An unnamed place with no candidates that owes no lookup ... has no clear one,
// and is not asked about."
describe("knownNearest: what is known of an existing place's nearest point of interest", () => {
  const base: Place = { id: "cafe" as PlaceId, tripId, ...cafe, source: "inferred" };

  it("is its provider identifier when it was named after a point of interest", () => {
    expect(knownNearest({ ...base, name: "% Arabica Kyoto Arashiyama", providerId: "osm:N5001" })).toEqual({ kind: "known", poi: "osm:N5001" });
  });

  it("is its provider identifier when it was named from a search result, which names the same map data", () => {
    expect(knownNearest({ ...base, name: "嵐山駅", providerId: "osm:N5002", source: "search" })).toEqual({ kind: "known", poi: "osm:N5002" });
  });

  it("is the one clear candidate of an unnamed place that keeps candidates", () => {
    expect(knownNearest({ ...base, candidates: cafeSide })).toEqual({ kind: "known", poi: "osm:N5001" });
  });

  it("is none for an unnamed place whose candidates have no clear one", () => {
    expect(knownNearest({ ...base, candidates: busySide })).toEqual({ kind: "none" });
    expect(knownNearest({ ...base, candidates: [arabica(45)] })).toEqual({ kind: "none" });
  });

  it("is none for an unnamed place looked up that found nothing, or saved while lookups were Off: no candidates, owing none", () => {
    expect(knownNearest(base)).toEqual({ kind: "none" });
  });

  it("is none for an unnamed place the user said needs no name, which is never looked up", () => {
    expect(knownNearest({ ...base, noNameNeeded: true })).toEqual({ kind: "none" });
    // trip-format.md: "such a place is not looked up, whatever else it carries".
    expect(knownNearest({ ...base, noNameNeeded: true, lookUp: true })).toEqual({ kind: "none" });
  });

  it("is to be asked for an unnamed place still owed a lookup", () => {
    expect(knownNearest({ ...base, lookUp: true })).toEqual({ kind: "ask" });
  });

  it("is to be asked for a place the user named by typing, with no provider identifier", () => {
    expect(knownNearest({ ...base, name: "Our café", source: "manual" })).toEqual({ kind: "ask" });
  });
});

// "A visit that the rule above puts at an existing place, one already in the trip or one this
// import made for an earlier visit" ... "the point of each visit ... (its first photo placed from
// its own coordinates, the point a new place would have taken)".
describe("importPhotos: the visits the distance rule put at an existing place", () => {
  it("lists a visit put at a place this import made for an earlier visit, with the visit's point and photos", () => {
    const r = arashiyama();
    expect(r.contents.places).toHaveLength(1);
    expect(r.joins).toHaveLength(1);
    const [join] = r.joins;
    expect(join?.placeId).toBe(madePlace(r, "c1").id);
    expect(join?.photoIds).toEqual([photoBy(r.contents, "s1").id]);
    expect(join?.lat).toBeCloseTo(station.lat, 9);
    expect(join?.lng).toBeCloseTo(station.lng, 9);
  });

  it("lists a visit put at a place already in the trip", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe)], NOW);
    const r = importPhotos(first.contents, [reading("s1", 5, 16, 57, station)], NOW + 1);
    expect(r.joins).toEqual([{ placeId: madePlace(first, "c1").id, photoIds: [photoBy(r.contents, "s1").id], lat: station.lat, lng: station.lng }]);
  });

  it("lists one entry per visit, each with every photo of that visit", () => {
    const r = importPhotos(empty, [reading("c1", 5, 10, 20, cafe), reading("s1", 5, 16, 57, station), reading("s2", 5, 17, 5, station)], NOW);
    expect(r.joins).toHaveLength(1);
    expect([...(r.joins[0]?.photoIds ?? [])].sort()).toEqual([photoBy(r.contents, "s1").id, photoBy(r.contents, "s2").id].sort());
  });

  it("lists no visit that got a new place of its own", () => {
    const r = importPhotos(empty, [reading("c1", 5, 10, 20, cafe), reading("b1", 5, 12, 0, bridge)], NOW);
    expect(r.contents.places).toHaveLength(2);
    expect(r.joins).toEqual([]);
  });

  it("lists nothing when the same photos are imported again", () => {
    const once = arashiyama();
    const again = importPhotos(once.contents, arashiyamaReadings, NOW + 1);
    expect(again.joins).toEqual([]);
    expect(again.contents).toEqual(once.contents);
  });
});

describe("splitApart: a visit gets a place of its own when both sides have one clear nearest point of interest and they differ", () => {
  // The user's decision, January 2027: the café and the station at Arashiyama, 67 m apart.
  it("keeps Arashiyama's station visit apart from the café: a new place named 嵐山駅, inferred, with its provider identifier and no candidates", () => {
    const r = arashiyama();
    const cafePlace = madePlace(r, "c1");
    const after = named(r, [stationSide], [[cafePlace.id, cafeSide]], [cafePlace.id]);

    expect(after.places).toHaveLength(2);
    const split = placeOf(after, "s1");
    expect(split?.id).toBe("apart-place-1");
    expect(split).toMatchObject({ tripId, name: "嵐山駅", providerId: "osm:N5002", source: "inferred", apartFrom: cafePlace.id });
    expect(split?.lat).toBeCloseTo(station.lat, 9);
    expect(split?.lng).toBeCloseTo(station.lng, 9);
    // "It keeps no candidates and is not on "Name places"."
    expect(split?.candidates).toBeUndefined();
    expect(split?.lookUp).toBeUndefined();
    // The café is as the import and its names left it: unnamed, its candidates to choose from.
    const cafeAfter = placeOf(after, "c1");
    expect(cafeAfter?.id).toBe(cafePlace.id);
    expect(cafeAfter?.name).toBeUndefined();
    expect(cafeAfter?.candidates).toEqual(cafeSide);
    expect(cafeAfter?.apartFrom).toBeUndefined();
    expectNoPhotoLost(r.contents, after);
  });

  // "the visit's photos leave the existing place, and the log they joined there ..., for a log at
  // the new place, whose time is its earliest photo's".
  it("moves the visit's photos out of the log they joined into a new log at the new place, timed by its earliest photo", () => {
    const r = arashiyama();
    expect(together(r.contents, "c1", "c2", "s1")).toBe(true);
    const cafeLog = logBy(r.contents, "c1");
    const cafePlace = madePlace(r, "c1");
    const after = named(r, [stationSide], [[cafePlace.id, cafeSide]], [cafePlace.id]);

    expect(after.logs).toHaveLength(2);
    const stationLog = logBy(after, "s1");
    expect(stationLog.id).toBe("apart-log-1");
    expect(stationLog.placeId).toBe("apart-place-1");
    expect(stationLog.time.instant).toBe(instantAt(5, 16, 57));
    // The café's log keeps its photos, its identifier and its time.
    expect(logBy(after, "c1").id).toBe(cafeLog.id);
    expect(together(after, "c1", "c2")).toBe(true);
    expect(logBy(after, "c1").time.instant).toBe(instantAt(5, 10, 20));
    expect(logBy(after, "c1").placeId).toBe(cafePlace.id);
  });

  // "The visit's own log moves with them when it holds nothing else."
  it("moves the visit's own log to the new place when it holds nothing else, making no other log", () => {
    // The bridge between them gives the station visit a log of its own at the café's place.
    const r = importPhotos(empty, [reading("c1", 5, 10, 20, cafe), reading("b1", 5, 12, 0, bridge), reading("s1", 5, 16, 57, station)], NOW);
    const ownLog = logBy(r.contents, "s1");
    expect(ownLog.placeId).toBe(madePlace(r, "c1").id);
    expect(together(r.contents, "c1", "s1")).toBe(false);
    const cafePlace = madePlace(r, "c1");
    const bridgePlace = madePlace(r, "b1");

    const after = named(r, [stationSide], [[cafePlace.id, cafeSide], [bridgePlace.id, []]], [cafePlace.id, bridgePlace.id]);

    expect(after.logs).toHaveLength(r.contents.logs.length);
    expect(logBy(after, "s1").id).toBe(ownLog.id);
    expect(logBy(after, "s1").placeId).toBe("apart-place-1");
    expectNoPhotoLost(r.contents, after);
  });

  // Kibune: "both bursts have the shrine's grounds at 0 m and stay one place".
  it("keeps Kibune's two bursts 56 m apart one place, the shrine being the clear nearest of both", () => {
    const r = importPhotos(empty, [reading("k1", 6, 11, 0, shrine), reading("k2", 6, 11, 3, shrine), reading("k3", 6, 11, 20, upper)], NOW);
    expect(r.joins).toHaveLength(1);
    const shrinePlace = madePlace(r, "k1");
    const withNames = applyLookups(r.contents, new Map([[shrinePlace.id, [kibune(0)]]]));
    const n = ids();

    const after = splitApart(withNames, r.joins, { joins: new Map([[0, [kibune(0)]]]), places: new Map([[shrinePlace.id, [kibune(0)]]]) }, n.place, n.log);

    expect(after).toEqual(withNames);
    expect(together(after, "k1", "k2", "k3")).toBe(true);
  });

  it("leaves the distance rule when the visit's point has two or more within 30 m, as on a busy street", () => {
    const r = arashiyama();
    const cafePlace = madePlace(r, "c1");
    const withNames = applyLookups(r.contents, new Map([[cafePlace.id, cafeSide]]));
    const after = named(r, [busySide], [[cafePlace.id, cafeSide]], [cafePlace.id]);
    expect(after).toEqual(withNames);
  });

  it("leaves the distance rule when the existing place's point has no clear one", () => {
    const r = arashiyama();
    const cafePlace = madePlace(r, "c1");
    const withNames = applyLookups(r.contents, new Map([[cafePlace.id, busySide]]));
    const after = named(r, [stationSide], [[cafePlace.id, busySide]], [cafePlace.id]);
    expect(after).toEqual(withNames);
  });

  it("leaves the distance rule when the visit's point has nothing within 30 m", () => {
    const r = arashiyama();
    const cafePlace = madePlace(r, "c1");
    const withNames = applyLookups(r.contents, new Map([[cafePlace.id, cafeSide]]));
    expect(named(r, [[arabica(63)]], [[cafePlace.id, cafeSide]], [cafePlace.id])).toEqual(withNames);
    expect(named(r, [[]], [[cafePlace.id, cafeSide]], [cafePlace.id])).toEqual(withNames);
  });

  // "Offline, while "Look up names automatically" is Off, or when an ask fails, is busy or does not
  // answer, the distance rule holds for the visits not yet decided."
  it("leaves the distance rule for a visit with no answer, as when the ask failed or was never made", () => {
    const r = arashiyama();
    const cafePlace = madePlace(r, "c1");
    const withNames = applyLookups(r.contents, new Map([[cafePlace.id, cafeSide]]));
    expect(named(r, [undefined], [[cafePlace.id, cafeSide]], [cafePlace.id])).toEqual(withNames);
    // The existing place's answer missing, the visit's found.
    expect(named(r, [stationSide], [])).toEqual(r.contents);
    // Nothing answered at all.
    expect(named(r, [], [])).toEqual(r.contents);
  });

  it("splits with the existing place known from its provider identifier, asking nothing about it", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe), reading("c2", 5, 10, 31, cafe)], NOW);
    const cafeId = madePlace(first, "c1").id;
    const nameCafe = (c: TripContents): TripContents => ({ ...c, places: c.places.map((p) => (p.id === cafeId ? { ...p, name: "% Arabica Kyoto Arashiyama", providerId: "osm:N5001" } : p)) });
    const r = importPhotos(nameCafe(first.contents), [reading("s1", 5, 16, 57, station)], NOW + 1);
    expect(r.joins).toHaveLength(1);

    const after = named(r, [stationSide], []);

    expect(placeOf(after, "s1")).toMatchObject({ name: "嵐山駅", providerId: "osm:N5002", apartFrom: cafeId });
    expect(placeOf(after, "c1")).toEqual(r.contents.places.find((p) => p.id === cafeId));
  });

  it("keeps a visit at an existing place whose provider identifier is the visit's own clear nearest", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe)], NOW);
    const cafeId = madePlace(first, "c1").id;
    const asStation: TripContents = { ...first.contents, places: first.contents.places.map((p) => (p.id === cafeId ? { ...p, name: "嵐山駅", providerId: "osm:N5002" } : p)) };
    const r = importPhotos(asStation, [reading("s1", 5, 16, 57, station)], NOW + 1);

    expect(named(r, [stationSide], [])).toEqual(r.contents);
  });

  it("splits with the existing place known from the candidates it keeps", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe)], NOW);
    const cafeId = madePlace(first, "c1").id;
    const offered = applyLookups(first.contents, new Map([[cafeId, cafeSide]]));
    const r = importPhotos(offered, [reading("s1", 5, 16, 57, station)], NOW + 1);

    const after = named(r, [stationSide], []);

    expect(placeOf(after, "s1")).toMatchObject({ name: "嵐山駅", apartFrom: cafeId });
  });

  it("keeps the distance rule at an existing unnamed place with no candidates that owes no lookup", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe)], NOW);
    const r = importPhotos(first.contents, [reading("s1", 5, 16, 57, station)], NOW + 1);
    expect(named(r, [stationSide], [])).toEqual(r.contents);
  });

  // "An existing place asked about only for this check takes nothing from the answer: it is not
  // named, gets no candidates and keeps what it owed."
  it("splits from an existing place asked about for the check, which takes nothing from the answer", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe)], NOW);
    const cafeId = madePlace(first, "c1").id;
    const owed: TripContents = { ...first.contents, places: first.contents.places.map((p) => (p.id === cafeId ? { ...p, lookUp: true as const } : p)) };
    const r = importPhotos(owed, [reading("s1", 5, 16, 57, station)], NOW + 1);
    const n = ids();

    const after = splitApart(r.contents, r.joins, { joins: new Map([[0, stationSide]]), places: new Map([[cafeId, cafeSide]]) }, n.place, n.log);

    expect(placeOf(after, "s1")).toMatchObject({ name: "嵐山駅", apartFrom: cafeId });
    expect(after.places.find((p) => p.id === cafeId)).toEqual(owed.places.find((p) => p.id === cafeId));
  });

  // "two visits whose clear point of interest is the same one share one new place".
  it("gives two visits with the same clear point of interest one new place", () => {
    // Café, station, café again, station again: each later visit is put at the café's place.
    const r = importPhotos(empty, [reading("c1", 5, 10, 20, cafe), reading("s1", 5, 12, 0, station), reading("c2", 5, 13, 0, cafe), reading("s2", 5, 16, 57, station)], NOW);
    expect(r.contents.places).toHaveLength(1);
    // The four visits went into one log at the café, so both station visits came from one log.
    expect(together(r.contents, "s1", "s2")).toBe(true);
    const cafePlace = madePlace(r, "c1");
    const answerFor = (j: ImportResult["joins"][number]) => (near(j, station) ? stationSide : cafeSide);

    const after = named(r, r.joins.map(answerFor), [[cafePlace.id, cafeSide]], [cafePlace.id]);

    expect(after.places).toHaveLength(2);
    expect(placeOf(after, "s1")?.id).toBe(placeOf(after, "s2")?.id);
    expect(placeOf(after, "s1")?.name).toBe("嵐山駅");
    expect(placeOf(after, "c2")?.id).toBe(cafePlace.id);
    // "Photos that went from one log go to one log."
    expect(together(after, "s1", "s2")).toBe(true);
    expectNoPhotoLost(r.contents, after);
  });

  it("makes one log at the new place for each log the visits' photos came from", () => {
    // The same walk on two days: each day's station visit joined that day's log at the café.
    const r = importPhotos(empty, [reading("c1", 5, 10, 20, cafe), reading("s1", 5, 16, 57, station), reading("c2", 6, 9, 0, cafe), reading("s2", 6, 11, 0, station)], NOW);
    expect(together(r.contents, "c1", "s1")).toBe(true);
    expect(together(r.contents, "c2", "s2")).toBe(true);
    const cafePlace = madePlace(r, "c1");
    const answerFor = (j: ImportResult["joins"][number]) => (near(j, station) ? stationSide : cafeSide);

    const after = named(r, r.joins.map(answerFor), [[cafePlace.id, cafeSide]], [cafePlace.id]);

    expect(placeOf(after, "s1")?.id).toBe(placeOf(after, "s2")?.id);
    expect(together(after, "s1", "s2")).toBe(false);
    expect(logBy(after, "s1").time.instant).toBe(instantAt(5, 16, 57));
    expect(logBy(after, "s2").time.instant).toBe(instantAt(6, 11, 0));
    expect(logBy(after, "c1").placeId).toBe(cafePlace.id);
    expect(logBy(after, "c2").placeId).toBe(cafePlace.id);
  });

  // "Only the visit's photos move: a photo placed by estimate between them and another visit stays
  // where it was, with its mark."
  it("leaves a photo placed by estimate between the café and the station where it was, with its mark", () => {
    const r = importPhotos(empty, [reading("c1", 5, 12, 40, cafe), reading("e1", 5, 13, 0, "absent"), reading("s1", 5, 13, 20, station)], NOW);
    expect(photoBy(r.contents, "e1").estimated).toBe("neighbours");
    const estimatedLog = logBy(r.contents, "e1");
    const cafePlace = madePlace(r, "c1");

    const after = named(r, [stationSide], [[cafePlace.id, cafeSide]], [cafePlace.id]);

    expect(placeOf(after, "s1")?.name).toBe("嵐山駅");
    expect(photoBy(after, "e1").estimated).toBe("neighbours");
    expect(logBy(after, "e1").id).toBe(estimatedLog.id);
    expect(logBy(after, "e1").placeId).toBe(cafePlace.id);
    expectNoPhotoLost(r.contents, after);
  });

  // "They were added by this same import, so this takes back only what it added, even from a log the
  // user dealt with."
  it("takes the visit's photos back even from a log the user dealt with, leaving what the user wrote", () => {
    const first = importPhotos(empty, [reading("c1", 5, 10, 20, cafe)], NOW);
    const cafeId = madePlace(first, "c1").id;
    const cafeLogId = logBy(first.contents, "c1").id;
    const dealt: TripContents = {
      ...first.contents,
      places: first.contents.places.map((p) => (p.id === cafeId ? { ...p, name: "% Arabica Kyoto Arashiyama", providerId: "osm:N5001" } : p)),
      logs: first.contents.logs.map((l) => (l.id === cafeLogId ? { ...l, description: "Coffee by the river", photosSetByUser: true as const } : l)),
    };
    const r = importPhotos(dealt, [reading("s1", 5, 16, 57, station)], NOW + 1);

    const after = named(r, [stationSide], []);

    expect(placeOf(after, "s1")?.name).toBe("嵐山駅");
    const cafeLog = after.logs.find((l) => l.id === cafeLogId);
    expect(cafeLog).toMatchObject({ description: "Coffee by the river", photosSetByUser: true, placeId: cafeId });
    expect(after.photos.filter((p) => p.logId === cafeLogId).map((p) => p.contentHash)).toEqual([photoBy(after, "c1").contentHash]);
  });

  // The rule over every answer: "gets a place of its own when both that place and the visit have
  // one clear nearest point of interest and the two differ"; and nothing is ever lost.
  it("splits exactly when both sides are clear and differ, whatever was found, and never loses a photo", () => {
    const pool = [arabica, ekimae, giftShop, kibune];
    const found = fc
      .tuple(fc.subarray([0, 1, 2, 3]), fc.array(fc.integer({ min: 0, max: 75 }), { minLength: 4, maxLength: 4 }))
      .map(([chosen, distances]) => chosen.map((i) => (pool[i] ?? arabica)(distances[i] ?? 0)));
    const clear = (cs: PoiCandidate[]) => {
      const within = cs.filter((c) => c.distanceMeters <= 30);
      return within.length === 1 ? within[0]?.providerId : undefined;
    };
    fc.assert(
      fc.property(found, found, (visitSide, placeSide) => {
        const r = arashiyama();
        const cafePlace = madePlace(r, "c1");
        const after = named(r, [visitSide], [[cafePlace.id, placeSide]], [cafePlace.id]);
        const a = clear(visitSide);
        const b = clear(placeSide);
        const splits = a !== undefined && b !== undefined && a !== b;
        expect(after.places).toHaveLength(splits ? 2 : 1);
        expect(placeOf(after, "s1")?.id === cafePlace.id).toBe(!splits);
        if (splits) expect(placeOf(after, "s1")?.providerId).toBe(a);
        expectNoPhotoLost(r.contents, after);
      }),
    );
  });
});

// ---- A trip holding a pair kept apart, as the import leaves it, written out for the to-do list's
// rules. Day 5: the café's log at 10:20 (two photos) and the station's at 16:57 (one photo).
const at = (day: number, hour: number, minute: number) => timeAt(day, hour, minute);
const place = (id: string, p: Point, fields: Partial<Place> = {}): Place => ({ id: id as PlaceId, tripId, ...p, source: "inferred", ...fields });
const log = (id: string, placeId: string | undefined, day: number, hour: number, minute: number, fields: Partial<Log> = {}): Log => ({
  id: id as LogId,
  tripId,
  time: at(day, hour, minute),
  createdAt: NOW,
  ...(placeId === undefined ? {} : { placeId: placeId as PlaceId }),
  ...fields,
});
let hashes = 0;
const photo = (id: string, logId: string, day: number, hour: number, minute: number, p: Point | "absent", fields: Partial<Photo> = {}): Photo => ({
  id: id as PhotoId,
  tripId,
  logId: logId as LogId,
  contentHash: String(++hashes).padStart(64, "a"),
  time: at(day, hour, minute),
  timeSource: "metadata",
  coords: p === "absent" ? { kind: "absent" } : { kind: "present", ...p },
  ...fields,
});

const cafePlace = place("cafe", cafe, { name: "% Arabica Kyoto Arashiyama", providerId: "osm:N5001" });
const stationPlace = place("station", station, { name: "嵐山駅", providerId: "osm:N5002", apartFrom: "cafe" as PlaceId });
const pair: TripContents = {
  ...empty,
  places: [cafePlace, stationPlace],
  logs: [log("cafe-log", "cafe", 5, 10, 20), log("station-log", "station", 5, 16, 57)],
  photos: [photo("c1", "cafe-log", 5, 10, 20, cafe), photo("c2", "cafe-log", 5, 10, 31, cafe), photo("s1", "station-log", 5, 16, 57, station)],
};
const logOfPhoto = (c: TripContents, photoId: string) => {
  const p = c.photos.find((x) => x.id === photoId);
  return c.logs.find((l) => l.id === p?.logId);
};
const sameLog = (c: TripContents, ...photoIds: string[]) => new Set(photoIds.map((id) => c.photos.find((p) => p.id === id)?.logId)).size === 1;
const withLogs = (c: TripContents, change: (l: Log) => Log): TripContents => ({ ...c, logs: c.logs.map(change) });

describe("placesToCheck: one row per place an import kept apart", () => {
  it("is the place kept apart, the place it was kept apart from, and how far apart their points are", () => {
    const rows = placesToCheck(pair);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.place).toEqual(stationPlace);
    expect(rows[0]?.other).toEqual(cafePlace);
    expect(Math.round(rows[0]?.meters ?? 0)).toBe(67);
  });

  it("has no row when no place was kept apart", () => {
    const checked = pair.places.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== "apartFrom")) as Place);
    expect(placesToCheck({ ...pair, places: checked })).toEqual([]);
    expect(placesToCheck(empty)).toEqual([]);
  });

  // "while both places are in the trip".
  it("has no row once the place it was kept apart from is gone", () => {
    const gone: TripContents = { ...pair, places: [stationPlace], logs: pair.logs.filter((l) => l.id !== "cafe-log"), photos: pair.photos.filter((p) => p.logId !== "cafe-log") };
    expect(placesToCheck(gone)).toEqual([]);
  });

  // "and the place kept apart has a log with photos"; sync.md: "a row whose place has no log with
  // photos is not shown".
  it("has no row when the place kept apart has no log with photos", () => {
    const noLogs: TripContents = { ...pair, logs: pair.logs.filter((l) => l.id !== "station-log"), photos: pair.photos.filter((p) => p.logId !== "station-log") };
    expect(placesToCheck(noLogs)).toEqual([]);
    const written: TripContents = { ...pair, logs: [pair.logs[0] as Log, log("station-log", "station", 5, 16, 57, { title: "Train home" })], photos: pair.photos.filter((p) => p.logId !== "station-log") };
    expect(placesToCheck(written)).toEqual([]);
  });

  it("still has the row when only the place it was kept apart from has no log with photos", () => {
    const bare: TripContents = { ...pair, logs: pair.logs.filter((l) => l.id !== "cafe-log"), photos: pair.photos.filter((p) => p.logId !== "cafe-log") };
    expect(placesToCheck(bare).map((r) => r.place.id)).toEqual(["station"]);
  });

  // "Rows run in the order of the place kept apart's first log."
  it("runs in the order of each place kept apart's first log, not the order the places are held in", () => {
    const shrinePlace = place("shrine", shrine, { name: "Kibune Shrine", providerId: "osm:W5003" });
    const teaPlace = place("tea", upper, { name: "Hiroya", providerId: "osm:N5010", apartFrom: "shrine" as PlaceId });
    const two: TripContents = {
      ...pair,
      places: [cafePlace, stationPlace, shrinePlace, teaPlace],
      logs: [...pair.logs, log("shrine-log", "shrine", 4, 9, 0), log("tea-log", "tea", 4, 9, 40)],
      photos: [...pair.photos, photo("k1", "shrine-log", 4, 9, 0, shrine), photo("t1", "tea-log", 4, 9, 40, upper)],
    };
    expect(placesToCheck(two).map((r) => r.place.id)).toEqual(["tea", "station"]);
  });
});

describe("keepApart: the two places stay apart and the row leaves the list", () => {
  it("drops apartFrom from the place kept apart and changes nothing else", () => {
    const after = keepApart(pair, "station" as PlaceId);
    const checked = after.places.find((p) => p.id === "station");
    expect(checked?.apartFrom).toBeUndefined();
    expect({ ...checked, apartFrom: undefined }).toEqual({ ...stationPlace, apartFrom: undefined });
    expect(after.places.find((p) => p.id === "cafe")).toEqual(cafePlace);
    expect(after.logs).toEqual(pair.logs);
    expect(after.photos).toEqual(pair.photos);
    expect(placesToCheck(after)).toEqual([]);
  });

  it("keeping apart twice is keeping apart once", () => {
    const once = keepApart(pair, "station" as PlaceId);
    expect(keepApart(once, "station" as PlaceId)).toEqual(once);
  });
});

// "Same place": "every log at the other place moves to the place whose name was kept, which keeps
// its point ..., and the other place is removed. Then each moved log, in time order, joins a log at
// the kept place as a visit would": the nearest in time on the same day, or within its gap across
// midnight, with nothing elsewhere between, neither written by hand nor with a time the user set;
// "the joined log is as "The merged log" describes".
describe("joinPlaces: Same place", () => {
  const described = withLogs(pair, (l) => (l.id === "cafe-log" ? { ...l, title: "Morning coffee", description: "Coffee by the river" } : { ...l, description: "Train home" }));

  it("keeping the earlier place's name, removes the other place and joins the café and the station into one log, 10:20 – 16:57", () => {
    const after = joinPlaces(described, "station" as PlaceId, "cafe" as PlaceId);

    expect(after.places).toEqual([cafePlace]);
    expect(after.logs).toHaveLength(1);
    const joined = after.logs[0];
    // The earlier log is kept, with its title; the descriptions are joined by a blank line.
    expect(joined?.id).toBe("cafe-log");
    expect(joined?.placeId).toBe("cafe");
    expect(joined?.title).toBe("Morning coffee");
    expect(joined?.description).toBe("Coffee by the river\n\nTrain home");
    expect(joined?.time.instant).toBe(instantAt(5, 10, 20));
    // A merge the user confirmed counts as a log whose photos the user moved.
    expect(joined?.photosSetByUser).toBe(true);
    expect(sameLog(after, "c1", "c2", "s1")).toBe(true);
    expectNoPhotoLost(described, after);
    expect(placesToCheck(after)).toEqual([]);
  });

  it("keeping the later place's name, the kept place keeps its own point and name and is no longer kept apart", () => {
    const after = joinPlaces(described, "station" as PlaceId, "station" as PlaceId);

    expect(after.places).toHaveLength(1);
    const kept = after.places[0];
    expect(kept?.id).toBe("station");
    expect(kept?.name).toBe("嵐山駅");
    expect(kept?.providerId).toBe("osm:N5002");
    expect(kept?.lat).toBe(station.lat);
    expect(kept?.lng).toBe(station.lng);
    expect(kept?.apartFrom).toBeUndefined();
    expect(after.logs).toHaveLength(1);
    expect(after.logs[0]?.id).toBe("cafe-log");
    expect(after.logs[0]?.placeId).toBe("station");
    expect(after.logs[0]?.time.instant).toBe(instantAt(5, 10, 20));
    expect(sameLog(after, "c1", "c2", "s1")).toBe(true);
    expectNoPhotoLost(described, after);
    expect(placesToCheck(after)).toEqual([]);
  });

  // "as moving a log to another place does": estimated marks go, and the place is the user's.
  it("moves a log that joins nothing as a move of its place: the place set by the user, estimated marks cleared", () => {
    const apartDays: TripContents = {
      ...pair,
      logs: [log("cafe-log", "cafe", 5, 10, 20), log("station-log", "station", 6, 16, 57)],
      photos: [photo("c1", "cafe-log", 5, 10, 20, cafe), photo("s1", "station-log", 6, 16, 57, station), photo("e1", "station-log", 6, 17, 0, "absent", { estimated: "neighbours" })],
    };
    const after = joinPlaces(apartDays, "station" as PlaceId, "cafe" as PlaceId);

    expect(after.logs).toHaveLength(2);
    const moved = logOfPhoto(after, "s1");
    expect(moved?.id).toBe("station-log");
    expect(moved?.placeId).toBe("cafe");
    expect(moved?.placeSetByUser).toBe(true);
    expect(after.photos.find((p) => p.id === "e1")?.estimated).toBeUndefined();
  });

  it("does not join a moved log on a different day", () => {
    const apartDays = withLogs(pair, (l) => (l.id === "station-log" ? { ...l, time: at(6, 16, 57) } : l));
    const shifted: TripContents = { ...apartDays, photos: apartDays.photos.map((p) => (p.id === "s1" ? { ...p, time: at(6, 16, 57) } : p)) };
    const after = joinPlaces(shifted, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(2);
    expect(sameLog(after, "c1", "s1")).toBe(false);
  });

  it("joins a moved log across midnight within the visit gap of the kept log", () => {
    const night: TripContents = {
      ...pair,
      logs: [log("cafe-log", "cafe", 5, 23, 40), log("station-log", "station", 6, 0, 5)],
      photos: [photo("c1", "cafe-log", 5, 23, 40, cafe), photo("c2", "cafe-log", 5, 23, 50, cafe), photo("s1", "station-log", 6, 0, 5, station)],
    };
    const after = joinPlaces(night, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(1);
    expect(sameLog(after, "c1", "c2", "s1")).toBe(true);
  });

  it("does not join across a log at another place between them", () => {
    const bridgePlace = place("bridge", bridge, { name: "Togetsukyo", providerId: "osm:W5020" });
    const between: TripContents = {
      ...pair,
      places: [...pair.places, bridgePlace],
      logs: [...pair.logs, log("bridge-log", "bridge", 5, 12, 0)],
      photos: [...pair.photos, photo("b1", "bridge-log", 5, 12, 0, bridge)],
    };
    const after = joinPlaces(between, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(3);
    expect(sameLog(after, "c1", "s1")).toBe(false);
    expect(logOfPhoto(after, "s1")?.placeId).toBe("cafe");
  });

  it("does not join a moved log whose time the user set", () => {
    const set = withLogs(pair, (l) => (l.id === "station-log" ? { ...l, timeSetByUser: true as const } : l));
    const after = joinPlaces(set, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(2);
    expect(sameLog(after, "c1", "s1")).toBe(false);
  });

  it("does not join a moved log into a log at the kept place whose time the user set", () => {
    const set = withLogs(pair, (l) => (l.id === "cafe-log" ? { ...l, timeSetByUser: true as const } : l));
    const after = joinPlaces(set, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(2);
  });

  it("does not join a moved log into a log written by hand at the kept place", () => {
    const written: TripContents = { ...pair, logs: [log("cafe-log", "cafe", 5, 10, 20, { title: "Coffee" }), pair.logs[1] as Log], photos: pair.photos.filter((p) => p.logId !== "cafe-log") };
    const after = joinPlaces(written, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(2);
    expect(logOfPhoto(after, "s1")?.id).toBe("station-log");
  });

  it("joins the moved logs in time order, each to the log nearest in time", () => {
    const twice: TripContents = {
      ...pair,
      logs: [log("cafe-log", "cafe", 5, 10, 20), log("station-noon", "station", 5, 12, 0), log("station-log", "station", 5, 16, 57)],
      photos: [photo("c1", "cafe-log", 5, 10, 20, cafe), photo("s0", "station-noon", 5, 12, 0, station), photo("s1", "station-log", 5, 16, 57, station)],
    };
    const after = joinPlaces(twice, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(1);
    expect(after.logs[0]?.id).toBe("cafe-log");
    expect(sameLog(after, "c1", "s0", "s1")).toBe(true);
  });

  // "Logs that were at the kept place before are not joined with each other."
  it("does not join the logs already at the kept place with each other", () => {
    const kept: TripContents = {
      ...pair,
      logs: [log("cafe-log", "cafe", 5, 10, 20), log("cafe-again", "cafe", 5, 14, 0), pair.logs[1] as Log],
      photos: [...pair.photos, photo("c3", "cafe-again", 5, 14, 0, cafe)],
    };
    const after = joinPlaces(kept, "station" as PlaceId, "cafe" as PlaceId);
    expect(after.logs).toHaveLength(2);
    expect(sameLog(after, "c1", "c3")).toBe(false);
    // The station's log joins the one nearest in time.
    expect(sameLog(after, "c3", "s1")).toBe(true);
  });

  it("never loses a photo and leaves one place fewer, whichever name is kept", () => {
    fc.assert(
      fc.property(fc.constantFrom("cafe", "station"), fc.boolean(), fc.boolean(), (keep, stationSet, otherDay) => {
        const moved = withLogs(pair, (l) => (l.id === "station-log" ? { ...l, ...(stationSet && { timeSetByUser: true as const }), ...(otherDay && { time: at(6, 9, 0) }) } : l));
        const c: TripContents = { ...moved, photos: moved.photos.map((p) => (p.id === "s1" && otherDay ? { ...p, time: at(6, 9, 0) } : p)) };
        const after = joinPlaces(c, "station" as PlaceId, keep as PlaceId);
        expect(after.places.map((p) => p.id)).toEqual([keep]);
        for (const l of after.logs) expect(l.placeId).toBe(keep);
        expectNoPhotoLost(c, after);
      }),
    );
  });
});
