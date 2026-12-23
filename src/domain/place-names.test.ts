import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyLookups,
  applyNames,
  awaitsName,
  chooseName,
  clearNoNameNeeded,
  editLog,
  importPhotos,
  instantFromWallClock,
  markGroupNoNameNeeded,
  markNoNameNeeded,
  markToLookUpAgain,
  NAMING_RULE,
  mergeLogs,
  nameFromCandidate,
  nameListText,
  nameRows,
  nameRowsByGroup,
  placesMadeBy,
  placesOwedLookup,
  placesToLookUpAgain,
  placesToName,
  readNames,
  renamePlace,
  toBeNamed,
  type FoundName,
  type GroupId,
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

// Naming places from nearby points of interest, and with an assistant:
// spec/features/photo-import.md, "Placing photos" (the new-place bullets), "After import" (the
// to-do list, "places with no name, shown by their coordinates") and "Dealing with the to-do
// list", "Name places" (every unnamed place with photos at it, "Looking up names"), and "Naming
// places with an assistant"; spec/features/map.md, "Editing a place" (naming drops the candidates);
// spec/open-questions.md, "When one nearby candidate is clearly the likely one" (the first rule:
// exactly one candidate within 30 m). What a user sees of it is in
// tests/e2e/both-place-names.spec.ts and tests/e2e/both-name-unnamed.spec.ts; asking the service
// during an import is in tests/run-import.test.ts.
//
// Signatures, exported from src/domain/index.ts (the file is src/domain/place-names.ts):
//
//   interface PoiCandidate { name: string; tag: string /* "amenity=cafe" */; distanceMeters: number; providerId: string /* "osm:N123" */ }
//   Place.candidates?: PoiCandidate[]
//   function chooseName(candidates: readonly PoiCandidate[]):
//     { kind: "named"; candidate: PoiCandidate } | { kind: "choose"; candidates: PoiCandidate[] } | { kind: "none" }
//   function awaitsName(place: Place): boolean                      // the place has no name
//   function placesToName(contents: TripContents): Place[]          // ordered by first visit
//   function placesMadeBy(before: TripContents, after: TripContents): Place[] // in time order of first log
//   function applyLookups(contents: TripContents, found: ReadonlyMap<PlaceId, readonly PoiCandidate[]>): TripContents
//   function nameFromCandidate(contents: TripContents, placeId: PlaceId, providerId: string): TripContents
//   Place.lookUp?: true   // an unnamed place the app still owes a lookup ("Looking up names")
//   function placesOwedLookup(contents: TripContents): Place[]      // the places on the list that carry the mark
//   function placesToLookUpAgain(contents: TripContents): Place[]   // the places on the list with no candidates ("Look up again")
//   function markToLookUpAgain(contents: TripContents, only?: ReadonlySet<PlaceId>): TripContents
//     // marks them owed (only those in `only`, when given); the same object when there are none
//
// Naming with an assistant:
//   interface NameRow { id: PlaceId; lat: number; lng: number; first: LocalTime }
//   function nameRows(contents: TripContents): NameRow[]            // in placesToName order
//   function nameListText(rows: readonly NameRow[]): string
//   interface FoundName { place: PlaceId; name: string; kind?: string; source?: string; sure: boolean }
//   function readNames(text: string, rows: readonly NameRow[]):
//     { kind: "none" } | { kind: "read"; names: FoundName[]; notFound: number; unmatched: number }
//   function applyNames(contents: TripContents, accepted: readonly { place: PlaceId; name: string }[]): TripContents

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;

const at = (hour: number, minute = 0, day = 1) => ({
  instant: instantFromWallClock({ year: 2026, month: 10, day, hour, minute, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});

const candidate = (name: string, distanceMeters: number, tag = "amenity=cafe", providerId = `osm:N${name.replace(/\W/g, "")}`): PoiCandidate => ({ name, tag, distanceMeters, providerId });

const station = candidate("Ximen Station", 18, "railway=station", "osm:N1001");
const cafe = candidate("Fong Da Coffee", 22, "amenity=cafe", "osm:N1002");
const temple = candidate("Longshan Temple", 0, "amenity=place_of_worship", "osm:W1003");
const park = candidate("Riverside Park", 0, "leisure=park", "osm:R1004");
const far = candidate("Night Market", 60, "amenity=marketplace", "osm:W1005");

// Places in Taipei, about 3.7 km apart.
const spotA = { lat: 25.0333, lng: 121.5 };
const spotB = { lat: 25.0667, lng: 121.5 };

const place = (id: string, fields: Partial<Place> = {}): Place => ({ id: id as PlaceId, tripId, ...spotA, source: "inferred", ...fields });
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
    coords: { kind: "present", ...spotA },
    ...fields,
  };
};
const trip = (places: Place[], logs: Log[], photos: Photo[]): TripContents => ({
  trip: { id: tripId, name: "Taipei", homeZone: { kind: "iana", name: "Asia/Taipei" } },
  places,
  logs,
  photos,
});
const ids = (places: readonly Place[]) => places.map((p) => p.id);

describe("chooseName", () => {
  // "Until the rule is tuned the app names no place on its own": the user's decision, December
  // 2026, after names landed on the wrong places of a trip to Kyoto and Nara.
  it("names no place on its own: the only candidate within 30 m is offered, nearest first", () => {
    expect(NAMING_RULE).toBe("offer");
    expect(chooseName([far, station])).toEqual({ kind: "choose", candidates: [station, far] });
    expect(chooseName([station])).toEqual({ kind: "choose", candidates: [station] });
  });

  it("over any candidates: never names a place unless naming is turned back on", () => {
    const arb = fc.record({
      name: fc.stringMatching(/^[a-z]{1,6}$/),
      tag: fc.constantFrom("amenity=cafe", "railway=station"),
      distanceMeters: fc.oneof(fc.constantFrom(0, 30, 75), fc.double({ min: 0, max: 75, noNaN: true })),
      providerId: fc.string({ minLength: 1, maxLength: 6 }).map((s) => `osm:N${s}`),
    });
    fc.assert(fc.property(fc.array(arb, { maxLength: 8 }), (candidates) => {
      expect(chooseName(candidates).kind).toBe(candidates.length === 0 ? "none" : "choose");
    }));
  });

  // The rule kept for when naming is turned back on: "exactly one candidate within 30 m".
  it("with naming turned on, names the place after the only candidate within 30 m, whatever lies farther off", () => {
    expect(chooseName([far, station], "name-one-close")).toEqual({ kind: "named", candidate: station });
  });

  it("with naming turned on, counts a candidate at exactly 30 m as within 30 m", () => {
    const edge = candidate("Edge Café", 30);
    expect(chooseName([edge, far], "name-one-close")).toEqual({ kind: "named", candidate: edge });
  });

  it("does not name the place after a lone candidate just beyond 30 m, offering it instead", () => {
    const beyond = candidate("Beyond Café", 30.5);
    expect(chooseName([beyond])).toEqual({ kind: "choose", candidates: [beyond] });
  });

  // "Otherwise, when there are candidates, the place stays unnamed": the app does not guess.
  it("offers the candidates when two are within 30 m", () => {
    expect(chooseName([cafe, station])).toEqual({ kind: "choose", candidates: [station, cafe] });
  });

  // open-questions.md: "A visit inside a park and a temple within it then has two candidates at 0 m and is asked about."
  it("asks about a point inside two areas, both at 0 m", () => {
    const result = chooseName([temple, park]);
    expect(result.kind).toBe("choose");
  });

  it("names nothing and offers nothing when there are no candidates", () => {
    expect(chooseName([])).toEqual({ kind: "none" });
  });

  // "keeps the nearest five, nearest first (a tie by name)".
  it("offers the nearest five, nearest first, a tie by name", () => {
    const many = [
      candidate("Golf", 70),
      candidate("Delta", 40),
      candidate("Bravo", 25),
      candidate("Echo", 40),
      candidate("Alpha", 25),
      candidate("Foxtrot", 55),
      candidate("Charlie", 31),
    ];
    const result = chooseName(many);
    expect(result.kind).toBe("choose");
    expect(result.kind === "choose" && result.candidates.map((c) => c.name)).toEqual(["Alpha", "Bravo", "Charlie", "Delta", "Echo"]);
  });

  it("with naming turned on, over any candidates: names iff exactly one is within 30 m, else offers at most five of them, nearest first", () => {
    const arb = fc.record({
      name: fc.stringMatching(/^[a-z]{1,6}$/),
      tag: fc.constantFrom("amenity=cafe", "railway=station", "tourism=attraction", "leisure=park"),
      distanceMeters: fc.oneof(fc.constantFrom(0, 30, 30.000001, 75), fc.double({ min: 0, max: 75, noNaN: true })),
      providerId: fc.string({ minLength: 1, maxLength: 6 }).map((s) => `osm:N${s}`),
    });
    fc.assert(
      fc.property(fc.array(arb, { maxLength: 12 }), (candidates) => {
        const result = chooseName(candidates, "name-one-close");
        const close = candidates.filter((c) => c.distanceMeters <= 30);
        if (candidates.length === 0) expect(result).toEqual({ kind: "none" });
        else if (close.length === 1) expect(result).toEqual({ kind: "named", candidate: close[0] });
        else {
          expect(result.kind).toBe("choose");
          if (result.kind !== "choose") return;
          expect(result.candidates.length).toBe(Math.min(5, candidates.length));
          for (const c of result.candidates) expect(candidates).toContainEqual(c);
          for (let i = 1; i < result.candidates.length; i++) {
            const [a, b] = [result.candidates[i - 1], result.candidates[i]];
            expect(a && b && (a.distanceMeters < b.distanceMeters || (a.distanceMeters === b.distanceMeters && a.name <= b.name))).toBe(true);
          }
          // None left out is nearer than one kept.
          const nearest = candidates.map((c) => c.distanceMeters).sort((x, y) => x - y).slice(0, 5);
          expect(result.candidates.map((c) => c.distanceMeters)).toEqual(nearest);
        }
      }),
    );
  });
});

describe("awaitsName", () => {
  // "Name places": "One row per place that has no name, however it came to have none".
  it("is true for a place with no name, with candidates or without", () => {
    expect(awaitsName(place("bare"))).toBe(true);
    expect(awaitsName(place("empty", { candidates: [] }))).toBe(true);
    expect(awaitsName(place("listed", { candidates: [station, cafe] }))).toBe(true);
    expect(awaitsName(place("dropped", { source: "manual" }))).toBe(true);
  });

  it("counts an empty name as none", () => {
    expect(awaitsName(place("blank", { name: "" }))).toBe(true);
  });

  it("is false for a named place, even with leftover candidates", () => {
    expect(awaitsName(place("named", { name: "Our hotel" }))).toBe(false);
    expect(awaitsName(place("leftover", { name: "Our hotel", candidates: [station, cafe] }))).toBe(false);
  });
});

describe("placesToName", () => {
  const listed = place("listed", { candidates: [station, cafe] });

  // "Name places": "One row per place that has no name, however it came to have none".
  it("lists an unnamed place with candidates and a log holding photos", () => {
    const contents = trip([listed], [log("visit", 10, { placeId: listed.id })], [photo("visit", 10)]);
    expect(ids(placesToName(contents))).toEqual(["listed"]);
  });

  it("counts an empty name as none", () => {
    const blank = place("blank", { name: "", candidates: [station, cafe] });
    const contents = trip([blank], [log("visit", 10, { placeId: blank.id })], [photo("visit", 10)]);
    expect(ids(placesToName(contents))).toEqual(["blank"]);
  });

  // "once it has a name, however it got one, its candidates no longer count" (an older app's rename can leave them).
  it("ignores a named place's leftover candidates", () => {
    const named = place("named", { name: "Our hotel", candidates: [station, cafe] });
    const contents = trip([named], [log("visit", 10, { placeId: named.id })], [photo("visit", 10)]);
    expect(placesToName(contents)).toEqual([]);
  });

  // "an import that found ... none, or that asked nothing because it was offline or the lookup
  // failed; a point dropped on the map and never named; a name cleared by a rename".
  it("lists an unnamed place without candidates, whatever made it", () => {
    const bare = place("bare");
    const empty = place("empty", { ...spotB, candidates: [] });
    const dropped = place("dropped", { lat: 25.1, lng: 121.6, source: "manual" });
    const contents = trip(
      [bare, empty, dropped],
      [log("a", 10, { placeId: bare.id }), log("b", 11, { placeId: empty.id }), log("c", 12, { placeId: dropped.id })],
      [photo("a", 10), photo("b", 11), photo("c", 12)],
    );
    expect(ids(placesToName(contents))).toEqual(["bare", "empty", "dropped"]);
  });

  it("lists a place whose name was cleared by a rename", () => {
    const hotel = place("hotel", { name: "Our hotel", source: "search" });
    const contents = trip([hotel], [log("h", 10, { placeId: hotel.id })], [photo("h", 10)]);
    expect(placesToName(contents)).toEqual([]);
    expect(ids(placesToName(renamePlace(contents, hotel.id, "")))).toEqual(["hotel"]);
  });

  it("does not list an unnamed place without candidates whose only log has no photos", () => {
    const bare = place("bare");
    expect(placesToName(trip([bare], [log("note", 19, { placeId: bare.id, description: "Tea" })], []))).toEqual([]);
  });

  it("does not list a place with candidates that no log is at", () => {
    expect(placesToName(trip([listed], [], []))).toEqual([]);
  });

  // "Only logs holding photos count ... a place to name with no photos at it is not on the list."
  it("does not list a place whose only log was written by hand, with no photos", () => {
    const contents = trip([listed], [log("note", 19, { placeId: listed.id, description: "Tea" })], []);
    expect(placesToName(contents)).toEqual([]);
  });

  it("lists each place once however many visits it has, in the order of their first visits", () => {
    const later = place("later", { ...spotB, candidates: [temple, park] });
    const contents = trip(
      [later, listed],
      [log("b1", 12, { placeId: later.id }), log("a1", 10, { placeId: listed.id }), log("a2", 15, { placeId: listed.id })],
      [photo("b1", 12), photo("a1", 10), photo("a2", 15)],
    );
    expect(ids(placesToName(contents))).toEqual(["listed", "later"]);
  });

  // "moving logs to or from it changes only which photos the row shows": the first visit is the first with photos.
  it("orders by the first visit holding photos, not a hand-written note before it", () => {
    const later = place("later", { ...spotB, candidates: [temple, park] });
    const contents = trip(
      [listed, later],
      [log("note", 8, { placeId: listed.id }), log("b1", 9, { placeId: later.id }), log("a1", 10, { placeId: listed.id })],
      [photo("b1", 9), photo("a1", 10)],
    );
    expect(ids(placesToName(contents))).toEqual(["later", "listed"]);
  });
});

// "Name places": "Only logs holding photos and without a title of their own count ... when every
// log at it has its own title, it leaves "Name places" and the count. A place with some of its logs
// untitled stays, for those logs." (the user's decision, December 2026).
describe("placesToName and logs with a title of their own", () => {
  const metro = place("metro");
  const lane = place("lane", { ...spotB, candidates: [station, cafe] });

  it("does not list an unnamed place whose only log holding photos has a title", () => {
    const contents = trip([metro], [log("ride", 9, { placeId: metro.id, title: "捷運上" })], [photo("ride", 9)]);
    expect(placesToName(contents)).toEqual([]);
  });

  it("does not list an unnamed place, with candidates, whose every log holding photos has a title", () => {
    const contents = trip(
      [lane],
      [log("noodles", 12, { placeId: lane.id, title: "Noodle stall" }), log("again", 15, { placeId: lane.id, title: "Back for more" })],
      [photo("noodles", 12), photo("again", 15)],
    );
    expect(placesToName(contents)).toEqual([]);
  });

  it("lists a place while one log holding photos there has no title", () => {
    const contents = trip(
      [lane],
      [log("noodles", 12, { placeId: lane.id, title: "Noodle stall" }), log("again", 15, { placeId: lane.id })],
      [photo("noodles", 12), photo("again", 15)],
    );
    expect(ids(placesToName(contents))).toEqual(["lane"]);
  });

  it("does not keep a place on the list for an untitled log without photos beside titled ones", () => {
    const contents = trip(
      [metro],
      [log("ride", 9, { placeId: metro.id, title: "捷運上" }), log("note", 10, { placeId: metro.id, description: "Crowded" })],
      [photo("ride", 9)],
    );
    expect(placesToName(contents)).toEqual([]);
  });

  it("orders by the first untitled visit holding photos, not a titled one before it", () => {
    // lane's first visit, at 8, has a title; its untitled one is at 11, after metro's at 10.
    const contents = trip(
      [lane, metro],
      [log("noodles", 8, { placeId: lane.id, title: "Noodle stall" }), log("ride", 10, { placeId: metro.id }), log("again", 11, { placeId: lane.id })],
      [photo("noodles", 8), photo("ride", 10), photo("again", 11)],
    );
    expect(ids(placesToName(contents))).toEqual(["metro", "lane"]);
  });

  it("lists the place again once its titled log's title is cleared", () => {
    const contents = trip([metro], [log("ride", 9, { placeId: metro.id, title: "捷運上" })], [photo("ride", 9)]);
    const cleared = editLog(contents, { logId: "ride" as LogId, time: { kind: "kept" }, place: { kind: "kept" }, title: "", moves: [] }, { newPlace: () => "np" as PlaceId, newLog: () => "nl" as LogId }, 9_000);
    expect(ids(placesToName(cleared))).toEqual(["metro"]);
  });

  it("over any titles: lists exactly the unnamed places with an untitled log holding photos", () => {
    const places = [metro, lane, place("named", { lat: 25.1, lng: 121.6, name: "Garden" })];
    fc.assert(
      fc.property(
        fc.array(fc.record({ at: fc.constantFrom(0, 1, 2), titled: fc.boolean(), photos: fc.boolean() }), { maxLength: 8 }),
        (specs) => {
          const logs = specs.map((s, i) => { const at = places[s.at]; return log(`l${String(i)}`, 8 + i, { ...(at && { placeId: at.id }), ...(s.titled ? { title: `Title ${String(i)}` } : {}) }); });
          const photos = specs.flatMap((s, i) => (s.photos ? [photo(`l${String(i)}`, 8 + i)] : []));
          const expected = places.filter((p) => p.name === undefined && specs.some((s) => places[s.at] === p && s.photos && !s.titled));
          expect(ids(placesToName(trip(places, logs, photos))).sort()).toEqual(ids(expected).sort());
        },
      ),
    );
  });
});

describe("placesMadeBy", () => {
  const reading = (hash: string, hour: number, spot: { lat: number; lng: number }): PhotoReading => ({
    contentHash: hash.repeat(64),
    capturedAt: { year: 2026, month: 10, day: 1, hour, minute: 0, second: 0 },
    offset: plus8,
    coords: { kind: "present", ...spot },
    modifiedAt: 0,
  });
  const empty = trip([], [], []);

  it("gives the places an import made, in the time order of their first logs", () => {
    // Chosen with the later spot first: the order is the photos' time, not the selection's.
    const after = importPhotos(empty, [reading("b", 16, spotB), reading("a", 10, spotA)], 1_000).contents;
    const made = placesMadeBy(empty, after);
    expect(made.map((p) => [p.lat, p.lng])).toEqual([[spotA.lat, spotA.lng], [spotB.lat, spotB.lng]]);
    for (const p of made) expect(p.source).toBe("inferred");
  });

  // "Only places the import made are named. A place the import reuses is never renamed."
  it("leaves out a place the import reused, named or not", () => {
    const before = importPhotos(empty, [reading("a", 10, spotA)], 1_000).contents;
    const after = importPhotos(before, [reading("c", 10, spotA), reading("b", 16, spotB)], 2_000).contents;
    expect(after.places.length).toBe(2);
    const made = placesMadeBy(before, after);
    expect(made.map((p) => p.lat)).toEqual([spotB.lat]);
    expect(made.map((p) => p.id)).not.toContain(before.places[0]?.id);
  });

  it("gives nothing for an import of photos already in the trip", () => {
    const before = importPhotos(empty, [reading("a", 10, spotA), reading("b", 16, spotB)], 1_000).contents;
    const after = importPhotos(before, [reading("a", 10, spotA), reading("b", 16, spotB)], 2_000).contents;
    expect(placesMadeBy(before, after)).toEqual([]);
  });

  // spec/implementation-guidelines.md, "Properties": the result does not depend on the order photos
  // were selected in, so neither do the places asked about.
  it("gives the same places, in the same order, whatever order the photos were selected in", () => {
    const spots = [spotA, spotB, { lat: 22.6167, lng: 120.3 }, { lat: 25.1, lng: 121.6 }];
    const all = spots.map((s, i) => reading(String.fromCharCode(97 + i), 9 + i * 2, s));
    const points = (rs: PhotoReading[]) => placesMadeBy(empty, importPhotos(empty, rs, 1_000).contents).map((p) => [p.lat, p.lng]);
    const expected = points(all);
    expect(expected).toHaveLength(4);
    fc.assert(fc.property(fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length }), (order) => {
      expect(points(order)).toEqual(expected);
    }));
  });
});

describe("applyLookups", () => {
  const a = place("a");
  const b = place("b", spotB);
  const contents = trip([a, b], [log("la", 10, { placeId: a.id }), log("lb", 16, { placeId: b.id })], [photo("la", 10), photo("lb", 16, { coords: { kind: "present", ...spotB } })]);

  it("offers a place's one clear candidate without naming the place, so it stays on the list to name", () => {
    const looked = applyLookups(contents, new Map([[a.id, [station, far]]]));
    const after = looked.places.find((p) => p.id === a.id);
    expect(after?.name).toBeUndefined();
    expect(after?.providerId).toBeUndefined();
    expect(after?.candidates).toEqual([station, far]);
    expect(ids(placesToName(looked))).toEqual(["a", "b"]);
  });

  it("keeps the names of places already named, by the app before or by the user", () => {
    const earlier = place("earlier", { name: "Ximen Station", providerId: station.providerId });
    const withEarlier = trip([earlier], [log("e", 10, { placeId: earlier.id })], [photo("e", 10)]);
    expect(applyLookups(withEarlier, new Map([[earlier.id, [cafe]]])).places).toEqual([earlier]);
  });

  it("with naming turned on, names a place after its one clear candidate, keeping its point and source, with the candidate's identifier", () => {
    const named = applyLookups(contents, new Map([[a.id, [station, far]]]), "name-one-close");
    const after = named.places.find((p) => p.id === a.id);
    expect(after).toMatchObject({ name: "Ximen Station", providerId: "osm:N1001", source: "inferred", lat: spotA.lat, lng: spotA.lng });
    expect(after?.candidates ?? []).toEqual([]);
    // b has no name either, so it stays on the list; a, named, leaves it.
    expect(ids(placesToName(named))).toEqual(["b"]);
  });

  it("keeps the nearest candidates, unnamed, so the place is on the list to name", () => {
    const named = applyLookups(contents, new Map([[a.id, [far, cafe, station]]]));
    const after = named.places.find((p) => p.id === a.id);
    expect(after?.name).toBeUndefined();
    expect(after?.providerId).toBeUndefined();
    expect(after?.candidates).toEqual([station, cafe, far]);
    expect(after).toMatchObject({ source: "inferred", lat: spotA.lat, lng: spotA.lng });
    expect(ids(placesToName(named))).toEqual(["a", "b"]);
  });

  it("leaves a place with no candidates unnamed, as it was", () => {
    const named = applyLookups(contents, new Map([[a.id, []]]));
    expect(named.places.find((p) => p.id === a.id)).toEqual(a);
  });

  it("leaves a place nothing was found for as it was, and every log and photo", () => {
    const named = applyLookups(contents, new Map([[a.id, [station]]]));
    expect(named.places.find((p) => p.id === b.id)).toEqual(b);
    expect(named.logs).toEqual(contents.logs);
    expect(named.photos).toEqual(contents.photos);
    expect(named.trip).toEqual(contents.trip);
  });

  // "Looking up names ... applies each answer by the import's rule: one candidate within 30 m names
  // the place and gives it the candidate's provider identifier, keeping its source (a point
  // picked by hand included)".
  it("with naming turned on, names any unnamed place by the same rule, a point picked by hand keeping its source", () => {
    const dropped = place("dropped", { source: "manual" });
    const cleared = place("cleared", { ...spotB, source: "search" });
    const withBoth = trip([dropped, cleared], [log("d", 10, { placeId: dropped.id }), log("c", 11, { placeId: cleared.id })], [photo("d", 10), photo("c", 11)]);
    const named = applyLookups(withBoth, new Map([[dropped.id, [station]], [cleared.id, [cafe, station]]]), "name-one-close");
    expect(named.places.find((p) => p.id === dropped.id)).toMatchObject({ name: "Ximen Station", providerId: "osm:N1001", source: "manual", lat: spotA.lat, lng: spotA.lng });
    expect(named.places.find((p) => p.id === cleared.id)).toMatchObject({ source: "search", candidates: [station, cafe] });
    expect(named.places.find((p) => p.id === cleared.id)?.name).toBeUndefined();
  });

  // "otherwise the candidates found become the row's": a lookup replaces candidates found before.
  it("replaces the candidates an unnamed place had with those found now", () => {
    const listed = place("listed", { candidates: [temple, park] });
    const withListed = trip([listed], [log("l", 10, { placeId: listed.id })], [photo("l", 10)]);
    expect(applyLookups(withListed, new Map([[listed.id, [far]]])).places[0]?.candidates).toEqual([far]);
  });

  // map.md, "Editing a place": "the app only ever names a place that has no name ... so it never overwrites the user's".
  it("never renames a place that has a name", () => {
    const hotel = place("hotel", { name: "Our hotel", source: "inferred" });
    const withHotel = trip([hotel], [log("h", 10, { placeId: hotel.id })], [photo("h", 10)]);
    expect(applyLookups(withHotel, new Map([[hotel.id, [station]]])).places).toEqual([hotel]);
    expect(applyLookups(withHotel, new Map([[hotel.id, [station, cafe]]])).places).toEqual([hotel]);
  });

  it("over any places and findings: never changes a named place, never moves a place, never touches logs or photos", () => {
    const arbCandidate = fc.record({
      name: fc.string({ minLength: 1, maxLength: 5 }),
      tag: fc.constantFrom("amenity=cafe", "railway=station"),
      distanceMeters: fc.double({ min: 0, max: 75, noNaN: true }),
      providerId: fc.string({ minLength: 1, maxLength: 5 }).map((s) => `osm:N${s}`),
    });
    const arbPlace = fc.record({
      name: fc.option(fc.string({ minLength: 1, maxLength: 8 }), { nil: undefined }),
      lat: fc.double({ min: -80, max: 80, noNaN: true }),
      lng: fc.double({ min: -179, max: 179, noNaN: true }),
      source: fc.constantFrom("inferred" as const, "search" as const, "manual" as const),
      found: fc.option(fc.array(arbCandidate, { maxLength: 7 }), { nil: undefined }),
    });
    fc.assert(
      fc.property(fc.array(arbPlace, { maxLength: 6 }), (specs) => {
        const places = specs.map((s, i) => place(`p${String(i)}`, { lat: s.lat, lng: s.lng, source: s.source, ...(s.name !== undefined && { name: s.name }) }));
        const logs = places.map((p, i) => log(`l${String(i)}`, 8 + i, { placeId: p.id }));
        const contents = trip(places, logs, logs.map((l, i) => photo(l.id, 8 + i)));
        const found = new Map(specs.flatMap((s, i) => (s.found ? [[`p${String(i)}` as PlaceId, s.found] as const] : [])));
        const named = applyLookups(contents, found);
        expect(named.places.map((p) => p.id)).toEqual(contents.places.map((p) => p.id));
        named.places.forEach((p, i) => {
          const before = contents.places[i];
          expect([p.lat, p.lng, p.source]).toEqual([before?.lat, before?.lng, before?.source]);
          if (before?.name !== undefined) expect(p).toEqual(before);
          if (p.candidates !== undefined) expect(p.candidates.length).toBeLessThanOrEqual(5);
        });
        expect(named.logs).toEqual(contents.logs);
        expect(named.photos).toEqual(contents.photos);
      }),
    );
  });
});

// "Name places", "Looking up names": "The places to look up are the unnamed places owed a lookup
// ... The mark is saved with the place and clears once a lookup answers for it, whatever it
// found, or the place gets a name. A name the user cleared ... [is] not owed one".
describe("the mark of a place owed a lookup", () => {
  const owed = (id: string, fields: Partial<Place> = {}) => place(id, { lookUp: true, ...fields });
  const a = owed("a");
  const b = owed("b", spotB);
  const c = owed("c", { lat: 25.1, lng: 121.6 });
  const left = owed("left", { lat: 25.2, lng: 121.7 });
  const contents = trip(
    [a, b, c, left],
    [log("la", 10, { placeId: a.id }), log("lb", 11, { placeId: b.id }), log("lc", 12, { placeId: c.id }), log("ll", 13, { placeId: left.id })],
    [photo("la", 10), photo("lb", 11), photo("lc", 12), photo("ll", 13)],
  );
  const placeIn = (x: TripContents, id: string) => x.places.find((p) => p.id === id);

  it("clears once a lookup answers for the place, whether it named it, gave it candidates or found nothing", () => {
    const after = applyLookups(contents, new Map([[a.id, [station]], [b.id, [station, cafe]], [c.id, []]]), "name-one-close");
    expect(placeIn(after, "a")).toMatchObject({ name: "Ximen Station" });
    expect(placeIn(after, "a")?.lookUp).toBeUndefined();
    expect(placeIn(after, "b")).toMatchObject({ candidates: [station, cafe] });
    expect(placeIn(after, "b")?.lookUp).toBeUndefined();
    // Nothing found is an answer: the place is no longer owed one, so it is not asked about again.
    expect(placeIn(after, "c")?.lookUp).toBeUndefined();
    expect(placeIn(after, "c")?.name).toBeUndefined();
  });

  it("stays on a place the lookup did not answer for", () => {
    const after = applyLookups(contents, new Map([[a.id, [station]]]));
    expect(placeIn(after, "left")).toEqual(left);
  });

  it("is never written as false or left behind as a key", () => {
    const after = applyLookups(contents, new Map([[a.id, [station]], [c.id, []]]));
    expect(Object.keys(placeIn(after, "a") ?? {})).not.toContain("lookUp");
    expect(Object.keys(placeIn(after, "c") ?? {})).not.toContain("lookUp");
  });

  it("clears when the place is named by hand, by a rename, a candidate or an assistant", () => {
    expect(placeIn(renamePlace(contents, a.id, "Our hotel"), "a")?.lookUp).toBeUndefined();
    const withCandidates = trip([owed("w", { candidates: [station, cafe] })], [log("lw", 10, { placeId: "w" as PlaceId })], [photo("lw", 10)]);
    expect(nameFromCandidate(withCandidates, "w" as PlaceId, cafe.providerId).places[0]?.lookUp).toBeUndefined();
    expect(placeIn(applyNames(contents, [{ place: b.id, name: "Harbour Steps" }]), "b")?.lookUp).toBeUndefined();
  });

  // "A name the user cleared ... [is] not owed one, so the app never names what the user ... chose to leave unnamed".
  it("is not set by clearing a name", () => {
    const hotel = place("hotel", { name: "Our hotel" });
    const withHotel = trip([hotel], [log("h", 10, { placeId: hotel.id })], [photo("h", 10)]);
    const cleared = placeIn(renamePlace(withHotel, hotel.id, ""), "hotel");
    expect(cleared?.name).toBeUndefined();
    expect(cleared?.lookUp).toBeUndefined();
  });

  it("over any answers: clears exactly the places answered for, and leaves every other place as it was", () => {
    fc.assert(
      fc.property(fc.subarray(["a", "b", "c", "left"]), fc.array(fc.constantFrom(station, cafe, far), { maxLength: 3 }), (answered, found) => {
        const after = applyLookups(contents, new Map(answered.map((id) => [id as PlaceId, found])));
        for (const p of after.places) {
          if (answered.includes(p.id)) expect(p.lookUp).toBeUndefined();
          else expect(p).toEqual(placeIn(contents, p.id));
        }
      }),
    );
  });
});

// "Looking up names": "Only places on the list are looked up and counted: an owed place with no
// photos at it keeps its mark until photos are at it." A place is on the list only when a log
// holding photos is at it ("Name places", the closing paragraph).
describe("placesOwedLookup", () => {
  const owed = (id: string, fields: Partial<Place> = {}) => place(id, { lookUp: true, ...fields });
  const withPhotos = owed("with-photos");
  const noteOnly = owed("note-only", spotB);
  const noLog = owed("no-log", { lat: 25.1, lng: 121.6 });
  const contents = trip(
    [withPhotos, noteOnly, noLog],
    [log("seen", 10, { placeId: withPhotos.id }), log("note", 11, { placeId: noteOnly.id, description: "Tea" })],
    [photo("seen", 10)],
  );

  it("gives an owed place with photos at it", () => {
    expect(ids(placesOwedLookup(contents))).toEqual(["with-photos"]);
  });

  it("leaves out an owed place whose only log has no photos, and one no log is at, keeping their marks", () => {
    const owedNow = ids(placesOwedLookup(contents));
    expect(owedNow).not.toContain("note-only");
    expect(owedNow).not.toContain("no-log");
    // Nothing is changed by leaving them out: the mark stays until photos are at the place.
    expect(contents.places.find((p) => p.id === noteOnly.id)?.lookUp).toBe(true);
  });

  it("gives the place once photos are at it", () => {
    const later = { ...contents, photos: [...contents.photos, photo("note", 11)] };
    expect(ids(placesOwedLookup(later))).toEqual(["with-photos", "note-only"]);
  });

  it("over any trip: gives exactly the places on the list that carry the mark", () => {
    const spotsOf = [spotA, spotB, { lat: 25.1, lng: 121.6 }, { lat: 25.2, lng: 121.7 }];
    const arbitraryPlace = fc.record({ name: fc.option(fc.constantFrom("", "Our hotel"), { nil: undefined }), lookUp: fc.boolean(), withCandidates: fc.boolean() });
    fc.assert(
      fc.property(
        fc.array(arbitraryPlace, { minLength: 1, maxLength: 4 }),
        fc.array(fc.record({ at: fc.nat(3), hour: fc.integer({ min: 6, max: 22 }), photos: fc.nat(2) }), { maxLength: 6 }),
        (placeSpecs, logSpecs) => {
          const places = placeSpecs.map((s, i) =>
            place(`p${String(i)}`, {
              ...spotsOf[i],
              ...(s.name === undefined ? {} : { name: s.name }),
              ...(s.lookUp ? { lookUp: true as const } : {}),
              ...(s.withCandidates ? { candidates: [station, cafe] } : {}),
            }),
          );
          const logs = logSpecs.map((s, i) => {
            const at = places[s.at % places.length];
            return log(`l${String(i)}`, s.hour, at ? { placeId: at.id } : {});
          });
          const photos = logSpecs.flatMap((s, i) => Array.from({ length: s.photos }, () => photo(`l${String(i)}`, s.hour)));
          const c = trip(places, logs, photos);
          const expected = placesToName(c).filter((p) => p.lookUp === true).map((p) => p.id).sort();
          expect([...ids(placesOwedLookup(c))].sort()).toEqual(expected);
        },
      ),
    );
  });
});

// "Name places", "Look up again": "When the group has rows without candidates and no place on the
// list is owed a lookup, a "Look up again" button ... asks about every unnamed place on the list
// that has no candidates, however it came to have none: never asked, answered with nothing found,
// a name the user cleared, or a point from location history. It marks them as owed a lookup, saved
// with each place ... A place with candidates is not asked about again: its row already offers
// them." The screen is in tests/e2e/both-look-up-again.spec.ts.
describe("placesToLookUpAgain and markToLookUpAgain", () => {
  const spotC = { lat: 25.1, lng: 121.6 };
  const spotD = { lat: 25.2, lng: 121.7 };
  const spotE = { lat: 25.3, lng: 121.8 };
  // Never asked: saved before the mark existed, no candidates, no mark.
  const neverAsked = place("never-asked");
  // Answered with nothing found: an empty list, or none kept.
  const nothingFound = place("nothing-found", { ...spotB, candidates: [] });
  // A name the user cleared.
  const clearedName = place("cleared-name", { ...spotC, source: "search", name: "" });
  // A place a location history made: inferred, its photo's place estimated from the history.
  const fromHistory = place("from-history", spotD);
  const withCandidates = place("with-candidates", { ...spotE, candidates: [station, cafe] });
  const named = place("named", { lat: 25.4, lng: 121.9, name: "Our hotel" });
  const noteOnly = place("note-only", { lat: 25.5, lng: 122 });
  const noLog = place("no-log", { lat: 25.6, lng: 122.1 });
  const titledOnly = place("titled-only", { lat: 25.7, lng: 122.2 });
  const contents = trip(
    [neverAsked, nothingFound, clearedName, fromHistory, withCandidates, named, noteOnly, noLog, titledOnly],
    [
      log("l-never", 9, { placeId: neverAsked.id }),
      log("l-nothing", 10, { placeId: nothingFound.id }),
      log("l-cleared", 11, { placeId: clearedName.id }),
      log("l-history", 12, { placeId: fromHistory.id }),
      log("l-candidates", 13, { placeId: withCandidates.id }),
      log("l-named", 14, { placeId: named.id }),
      log("l-note", 15, { placeId: noteOnly.id, description: "Tea" }),
      log("l-titled", 16, { placeId: titledOnly.id, title: "On the train" }),
    ],
    [
      photo("l-never", 9),
      photo("l-nothing", 10),
      photo("l-cleared", 11),
      photo("l-history", 12, { coords: { kind: "absent" }, estimated: "history" }),
      photo("l-candidates", 13),
      photo("l-named", 14),
      photo("l-titled", 16),
    ],
  );
  const placeIn = (x: TripContents, id: string) => x.places.find((p) => p.id === id);
  const toAsk = ["never-asked", "nothing-found", "cleared-name", "from-history"];

  it("gives every unnamed place on the list without candidates, however it came to have none, in the list's order", () => {
    expect(ids(placesToLookUpAgain(contents))).toEqual(toAsk);
  });

  // "A place with candidates is not asked about again: its row already offers them."
  it("leaves out a place with candidates", () => {
    expect(ids(placesToLookUpAgain(contents))).not.toContain("with-candidates");
  });

  // "every unnamed place on the list".
  it("leaves out a named place, and unnamed places not on the list: no photos at it, no log, or only titled logs", () => {
    const given = ids(placesToLookUpAgain(contents));
    for (const id of ["named", "note-only", "no-log", "titled-only"]) expect(given).not.toContain(id);
  });

  it("gives a place already owed a lookup that has no candidates too", () => {
    const owedAlready = { ...contents, places: contents.places.map((p) => (p.id === neverAsked.id ? { ...p, lookUp: true as const } : p)) };
    expect(ids(placesToLookUpAgain(owedAlready))).toEqual(toAsk);
  });

  it("gives nothing for a trip whose unnamed places on the list all have candidates", () => {
    const c = trip([withCandidates, named], [log("a", 9, { placeId: withCandidates.id }), log("b", 10, { placeId: named.id })], [photo("a", 9), photo("b", 10)]);
    expect(placesToLookUpAgain(c)).toEqual([]);
  });

  // "It marks them as owed a lookup, saved with each place".
  it("marks exactly those places owed a lookup", () => {
    const marked = markToLookUpAgain(contents);
    for (const id of toAsk) expect(placeIn(marked, id)?.lookUp).toBe(true);
    expect(ids(placesOwedLookup(marked))).toEqual(toAsk);
  });

  it("changes nothing else: the marked places otherwise as they were, every other place, log and photo as it was", () => {
    const marked = markToLookUpAgain(contents);
    for (const p of marked.places) {
      const before = placeIn(contents, p.id);
      if (toAsk.includes(p.id)) expect(p).toEqual({ ...before, lookUp: true });
      else expect(p).toEqual(before);
    }
    expect(marked.places).toHaveLength(contents.places.length);
    expect(marked.trip).toEqual(contents.trip);
    expect(marked.logs).toEqual(contents.logs);
    expect(marked.photos).toEqual(contents.photos);
  });

  it("does not change the trip it is given", () => {
    const copy = structuredClone(contents);
    markToLookUpAgain(contents);
    expect(contents).toEqual(copy);
  });

  it("gives back the same trip, unchanged, when there is nothing to mark", () => {
    const c = trip([withCandidates, named], [log("a", 9, { placeId: withCandidates.id }), log("b", 10, { placeId: named.id })], [photo("a", 9), photo("b", 10)]);
    expect(markToLookUpAgain(c)).toBe(c);
    const empty = trip([], [], []);
    expect(markToLookUpAgain(empty)).toBe(empty);
  });

  // "with none the row stays, "No nearby place found", no longer owed, so the button shows again."
  it("a place answered with nothing after being marked is no longer owed and can be looked up again", () => {
    const marked = markToLookUpAgain(contents);
    const answered = applyLookups(marked, new Map(toAsk.map((id) => [id as PlaceId, []])));
    expect(placesOwedLookup(answered)).toEqual([]);
    expect(ids(placesToLookUpAgain(answered))).toEqual(toAsk);
  });

  // "one candidate within 30 m names the place, several become the row's choices".
  it("a marked place answered with candidates leaves what is looked up again", () => {
    const marked = markToLookUpAgain(contents);
    const answered = applyLookups(marked, new Map([[neverAsked.id, [station]], [nothingFound.id, [station, cafe]]]));
    expect(ids(placesToLookUpAgain(answered))).toEqual(["cleared-name", "from-history"]);
  });

  it("over any trip: marks exactly the places on the list without candidates, leaves every other place as it was, and marking twice changes nothing more", () => {
    const spotsOf = [spotA, spotB, spotC, spotD];
    const arbitraryPlace = fc.record({
      name: fc.option(fc.constantFrom("", "Our hotel"), { nil: undefined }),
      lookUp: fc.boolean(),
      candidates: fc.constantFrom<"none" | "empty" | "some">("none", "empty", "some"),
    });
    fc.assert(
      fc.property(
        fc.array(arbitraryPlace, { minLength: 1, maxLength: 4 }),
        fc.array(fc.record({ at: fc.nat(3), hour: fc.integer({ min: 6, max: 22 }), photos: fc.nat(2), titled: fc.boolean() }), { maxLength: 6 }),
        (placeSpecs, logSpecs) => {
          const places = placeSpecs.map((s, i) =>
            place(`p${String(i)}`, {
              ...spotsOf[i],
              ...(s.name === undefined ? {} : { name: s.name }),
              ...(s.lookUp ? { lookUp: true as const } : {}),
              ...(s.candidates === "some" ? { candidates: [station, cafe] } : s.candidates === "empty" ? { candidates: [] } : {}),
            }),
          );
          const logs = logSpecs.map((s, i) => {
            const at = places[s.at % places.length];
            return log(`l${String(i)}`, s.hour, { ...(at ? { placeId: at.id } : {}), ...(s.titled ? { title: "A title" } : {}) });
          });
          const photos = logSpecs.flatMap((s, i) => Array.from({ length: s.photos }, () => photo(`l${String(i)}`, s.hour)));
          const c = trip(places, logs, photos);

          const expected = placesToName(c).filter((p) => (p.candidates ?? []).length === 0).map((p) => p.id);
          expect(ids(placesToLookUpAgain(c))).toEqual(expected);

          const marked = markToLookUpAgain(c);
          if (expected.length === 0) expect(marked).toBe(c);
          for (const p of marked.places) {
            const before = placeIn(c, p.id);
            if (expected.includes(p.id)) expect(p).toEqual({ ...before, lookUp: true });
            else expect(p).toEqual(before);
          }
          expect(markToLookUpAgain(marked)).toEqual(marked);
        },
      ),
    );
  });

  // The edit form's "To do" box: "Look up again", which asks about this one place as the list's
  // "Look up again" asks about all of them (spec/features/timeline.md, "Editing a log", "To do").
  //   function markToLookUpAgain(contents: TripContents, only?: ReadonlySet<PlaceId>): TripContents
  // marks only the places of `only` among those placesToLookUpAgain lists.
  describe("limited to some places", () => {
    const only = (...placeIds: string[]): ReadonlySet<PlaceId> => new Set(placeIds as PlaceId[]);

    it("marks only the one place asked about, leaving the other places to look up again unmarked", () => {
      const marked = markToLookUpAgain(contents, only("nothing-found"));
      expect(ids(placesOwedLookup(marked))).toEqual(["nothing-found"]);
      for (const p of marked.places) {
        const before = placeIn(contents, p.id);
        expect(p).toEqual(p.id === "nothing-found" ? { ...before, lookUp: true } : before);
      }
      expect(marked.logs).toEqual(contents.logs);
      expect(marked.photos).toEqual(contents.photos);
    });

    it("marks nothing for a place that would not be looked up again: one with candidates, a named place, or one off the list", () => {
      for (const id of ["with-candidates", "named", "note-only", "no-log", "titled-only", "nowhere"]) {
        expect(markToLookUpAgain(contents, only(id)), id).toBe(contents);
      }
    });

    it("marks those of several places asked about that are to be looked up again, and no others", () => {
      const marked = markToLookUpAgain(contents, only("never-asked", "with-candidates", "from-history"));
      expect(ids(placesOwedLookup(marked))).toEqual(["never-asked", "from-history"]);
    });

    it("gives back the same trip for an empty set", () => {
      expect(markToLookUpAgain(contents, only())).toBe(contents);
    });

    it("does not change the trip it is given", () => {
      const copy = structuredClone(contents);
      markToLookUpAgain(contents, only("never-asked"));
      expect(contents).toEqual(copy);
    });

    it("over any choice of places: marks exactly those both chosen and to be looked up again", () => {
      const all = contents.places.map((p) => p.id);
      fc.assert(
        fc.property(fc.subarray(all), (chosen) => {
          const set = new Set(chosen);
          const expected = ids(placesToLookUpAgain(contents)).filter((id) => set.has(id));
          const marked = markToLookUpAgain(contents, set);
          if (expected.length === 0) expect(marked).toBe(contents);
          expect(ids(placesOwedLookup(marked))).toEqual(expected);
          for (const p of marked.places) {
            const before = placeIn(contents, p.id);
            expect(p).toEqual(expected.includes(p.id) ? { ...before, lookUp: true } : before);
          }
          // Asking about every place is asking about all of them.
          expect(markToLookUpAgain(contents, new Set(all))).toEqual(markToLookUpAgain(contents));
        }),
      );
    });
  });
});

describe("naming a place by hand", () => {
  const toName = place("spot", { candidates: [station, cafe, far] });
  const contents = trip(
    [toName],
    [log("morning", 10, { placeId: toName.id }), log("evening", 19, { placeId: toName.id })],
    [photo("morning", 10), photo("evening", 19)],
  );

  // "Choosing a candidate saves at once: the place takes its name and provider identifier, keeping its source."
  it("takes a chosen candidate's name and identifier, keeps its point and source, and drops the candidates", () => {
    const named = nameFromCandidate(contents, toName.id, "osm:N1002");
    const after = named.places[0];
    expect(after).toMatchObject({ id: toName.id, name: "Fong Da Coffee", providerId: "osm:N1002", source: "inferred", lat: spotA.lat, lng: spotA.lng });
    expect(after?.candidates).toBeUndefined();
    // "... and the row goes, for every log at the place."
    expect(placesToName(named)).toEqual([]);
    expect(named.logs).toEqual(contents.logs);
  });

  // map.md, "Editing a place": "Naming a place that had candidates to choose from takes it off the to-do list and drops the candidates".
  it("renaming the place drops its candidates", () => {
    const renamed = renamePlace(contents, toName.id, "Grandma's");
    expect(renamed.places[0]).toMatchObject({ name: "Grandma's", source: "inferred" });
    expect(renamed.places[0]?.candidates).toBeUndefined();
    expect(placesToName(renamed)).toEqual([]);
  });

  // "An empty name leaves the place unnamed": it is still to be named.
  it("renaming with an empty name keeps the candidates, and the place stays on the list", () => {
    for (const name of [undefined, ""]) {
      const renamed = renamePlace(contents, toName.id, name);
      expect(renamed.places[0]?.candidates).toEqual(toName.candidates);
      expect(ids(placesToName(renamed))).toEqual(["spot"]);
    }
  });

  // timeline.md, "Editing a log": "Rename <place>" in the edit form names it, the "Type a name" route.
  it("naming the place from a log's edit form drops its candidates", () => {
    const edited = editLog(
      contents,
      { logId: "evening" as LogId, time: { kind: "kept" }, place: { kind: "kept" }, placeName: { name: "Grandma's" }, moves: [] },
      { newPlace: () => "new-place" as PlaceId, newLog: () => "new-log" as LogId },
      9_000,
    );
    expect(edited.places.find((p) => p.id === toName.id)).toMatchObject({ name: "Grandma's" });
    expect(edited.places.find((p) => p.id === toName.id)?.candidates).toBeUndefined();
    expect(placesToName(edited)).toEqual([]);
  });

  // "moving logs to or from it changes only which photos the row shows".
  it("keeps the place on the list while a log holding photos is still at it, and not once none is", () => {
    const other = place("other", { ...spotB, name: "Garden", source: "search" });
    const withOther = { ...contents, places: [...contents.places, other] };
    const move = (c: TripContents, logId: string) =>
      editLog(c, { logId: logId as LogId, time: { kind: "kept" }, place: { kind: "existing", id: other.id }, moves: [] }, { newPlace: () => "np" as PlaceId, newLog: () => "nl" as LogId }, 9_000);
    const one = move(withOther, "evening");
    expect(ids(placesToName(one))).toEqual(["spot"]);
    expect(one.places.find((p) => p.id === toName.id)?.candidates).toEqual(toName.candidates);
    expect(placesToName(move(one, "morning"))).toEqual([]);
  });
});

// ---- Naming places with an assistant: spec/features/photo-import.md, "Naming places with an assistant".

/**
 * Three places to name and one named place, in Taipei at +08:00 on 1 and 2 October 2026:
 * - lane, no candidates, first visited 10:20 (a hand-written note there at 9:00 does not count),
 *   visited again at 15:00;
 * - corner, with candidates, 16:05;
 * - dropped, a point picked by hand, at 01:30 on 2 October (still 1 October in UTC);
 * - garden, named, 12:00.
 */
const lane = place("lane", { lat: 31.20803, lng: 121.46417 });
const corner = place("corner", { lat: 31.21554, lng: 121.45596, candidates: [station, cafe] });
const dropped = place("dropped", { lat: -33.85678, lng: 151.21529, source: "manual" });
const garden = place("garden", { ...spotB, name: "Garden", source: "search" });
const minuteLog = (id: string, hour: number, minute: number, day: number, fields: Partial<Log>): Log => ({ ...log(id, hour, fields), time: at(hour, minute, day) });
const naming = trip(
  [garden, dropped, corner, lane],
  [
    minuteLog("note", 9, 0, 1, { placeId: lane.id, description: "Tea" }),
    minuteLog("lane-1", 10, 20, 1, { placeId: lane.id }),
    minuteLog("lunch", 12, 0, 1, { placeId: garden.id }),
    minuteLog("lane-2", 15, 0, 1, { placeId: lane.id }),
    minuteLog("corner-1", 16, 5, 1, { placeId: corner.id }),
    minuteLog("night", 1, 30, 2, { placeId: dropped.id }),
  ],
  [photo("lane-1", 10), photo("lunch", 12), photo("lane-2", 15), photo("corner-1", 16), photo("night", 1)],
);
/** The rows of `naming`, worked out in each test so one failing to work them out fails only those tests. */
const rows = () => nameRows(naming);
const readOf = (reading: ReturnType<typeof readNames>) => {
  if (reading.kind !== "read") throw new Error("expected names to be read");
  return reading;
};
const fencedJson = (json: unknown) => "Here is what I found:\n\n```json\n" + JSON.stringify(json, null, 2) + "\n```\n\nI searched the web and OpenStreetMap.";
const nameAnswer = (fields: Record<string, unknown>) => ({ found: true, kind: "Café", source: "https://example.com/page", sure: true, ...fields });

describe("nameRows", () => {
  it("has one row per place to name, in the order of their first visits, with each place's point", () => {
    expect(rows().map((r) => [r.id, r.lat, r.lng])).toEqual([
      ["lane", lane.lat, lane.lng],
      ["corner", corner.lat, corner.lng],
      ["dropped", dropped.lat, dropped.lng],
    ]);
  });

  it("gives the first visit holding photos as the row's time, not a note before it or a later visit", () => {
    expect(rows()[0]?.first).toEqual(at(10, 20, 1));
    expect(rows()[2]?.first).toEqual(at(1, 30, 2));
  });

  it("is empty when every place has a name", () => {
    expect(nameRows(trip([garden], [log("lunch", 12, { placeId: garden.id })], [photo("lunch", 12)]))).toEqual([]);
  });

  // "Name places": untitled logs "give the row its photos and first visit"; a place whose every
  // log has its own title is not on the list.
  it("gives the first untitled visit holding photos as the row's time, not a titled one before it", () => {
    const titledFirst = { ...naming, logs: naming.logs.map((l) => (l.id === "lane-1" ? { ...l, title: "Silk shop" } : l)) };
    expect(nameRows(titledFirst).find((r) => r.id === "lane")?.first).toEqual(at(15, 0, 1));
  });

  it("leaves out a place whose every log holding photos has a title", () => {
    const allTitled = { ...naming, logs: naming.logs.map((l) => (l.id === "lane-1" || l.id === "lane-2" ? { ...l, title: `Lane ${l.id}` } : l)) };
    expect(nameRows(allTitled).map((r) => r.id)).toEqual(["corner", "dropped"]);
  });
});

describe("nameListText", () => {
  const text = () => nameListText(rows());

  // "one line per row, `id | lat, lng | date time` ... rounded to four decimal places ... the first visit's, local, as `2026-12-03 14:20`".
  it("has one line per row, 'id | lat, lng | date time', the coordinates to four decimals", () => {
    expect(text()).toMatch(/^lane \| 31\.2080, 121\.4642 \| 2026-10-01 10:20$/m);
    expect(text()).toMatch(/^corner \| 31\.2155, 121\.4560 \| 2026-10-01 16:05$/m);
    expect(text()).toMatch(/^dropped \| -33\.8568, 151\.2153 \| 2026-10-02 01:30$/m);
  });

  it("lists the rows in order, and nothing for a named place or a later visit", () => {
    const lines = text().split("\n").filter((l) => / \| \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(l));
    expect(lines.map((l) => l.split(" | ")[0])).toEqual(["lane", "corner", "dropped"]);
    expect(text()).not.toContain("15:00");
    expect(text()).not.toMatch(/^garden \|/m);
  });

  it("reads the date and time in the visit's own zone, not in UTC", () => {
    // 01:30 on 2 October at +08:00 is 17:30 on 1 October in UTC.
    expect(text()).not.toContain("2026-10-01 17:30");
  });

  // "answer with a JSON array, one object per line: {"id", "name", "kind", "found", "source", "sure"}".
  it("asks for a JSON array with id, name, kind, found, source and sure", () => {
    expect(text()).toMatch(/JSON/);
    for (const field of ["id", "name", "kind", "found", "source", "sure"]) expect(text()).toContain(`"${field}"`);
  });

  // "ask the assistant to search the web and maps ... to answer "not found" rather than guess, and to make nothing up".
  it("asks for a search of the web and maps, and 'not found' rather than a guess", () => {
    expect(text()).toMatch(/search/i);
    expect(text()).toMatch(/web/i);
    expect(text()).toMatch(/map/i);
    expect(text()).toMatch(/not found/i);
    expect(text()).toMatch(/guess/i);
  });

  // "Nothing else from the trip: no photos, no names you wrote, not the trip's name."
  it("holds nothing else from the trip: not its name, a place's name, candidates, notes or photos", () => {
    for (const kept of ["Taipei", "Garden", "Ximen Station", "Fong Da Coffee", "Tea", "osm:N1001"]) expect(text()).not.toContain(kept);
    for (const p of naming.photos) expect(text()).not.toContain(p.contentHash);
  });

  it("has no line of places when there are no rows", () => {
    expect(nameListText([])).not.toMatch(/ \| \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/m);
  });
});

describe("readNames", () => {
  it("reads a plain array, matching each answer to its row by id", () => {
    const reading = readOf(readNames(JSON.stringify([nameAnswer({ id: "lane", name: "Tianzifang", kind: "Shopping lanes", source: "https://example.com/tianzifang" })]), rows()));
    const expected: FoundName[] = [{ place: "lane" as PlaceId, name: "Tianzifang", kind: "Shopping lanes", source: "https://example.com/tianzifang", sure: true }];
    expect(reading.names).toEqual(expected);
    expect(reading).toMatchObject({ notFound: 0, unmatched: 0 });
  });

  it("reads an array wrapped in prose and a code fence", () => {
    expect(readOf(readNames(fencedJson([nameAnswer({ id: "corner", name: "Jing'an Corner Café" })]), rows())).names.map((n) => n.place)).toEqual(["corner"]);
  });

  it("reads an array wrapped in prose without a fence", () => {
    const text = `Sure! ${JSON.stringify([nameAnswer({ id: "dropped", name: "Harbour Steps" })])} Hope that helps.`;
    expect(readOf(readNames(text, rows())).names.map((n) => n.place)).toEqual(["dropped"]);
  });

  // "An answer matches a row by its id only, since the rows have no names."
  it("counts an answer whose id is no row's as matching nothing, whatever its name", () => {
    const reading = readOf(readNames(JSON.stringify([
      nameAnswer({ id: "lane", name: "Tianzifang" }),
      nameAnswer({ id: "elsewhere", name: "Yu Garden" }),
      nameAnswer({ id: "garden", name: "Garden" }),
    ]), rows()));
    expect(reading.names.map((n) => n.place)).toEqual(["lane"]);
    expect(reading.unmatched).toBe(2);
  });

  // "`found` false, or a name missing or empty, is not found."
  it("counts 'found' false, a null name, a missing name and an empty name as not found", () => {
    const reading = readOf(readNames(fencedJson([
      { id: "lane", name: null, found: false, source: null, sure: false },
      nameAnswer({ id: "corner", name: "Somewhere", found: false }),
      { id: "dropped", found: true, source: "https://example.com", sure: true },
    ]), rows()));
    expect(reading).toEqual({ kind: "read", names: [], notFound: 3, unmatched: 0 });
    expect(readOf(readNames(JSON.stringify([nameAnswer({ id: "lane", name: "" })]), rows()))).toMatchObject({ names: [], notFound: 1 });
  });

  it("counts only the first of two answers for one row", () => {
    const reading = readOf(readNames(JSON.stringify([nameAnswer({ id: "lane", name: "First" }), nameAnswer({ id: "lane", name: "Second" })]), rows()));
    expect(reading.names).toEqual([expect.objectContaining({ place: "lane", name: "First" })]);
  });

  it("counts the first of two answers for one row even when it says not found", () => {
    const reading = readOf(readNames(JSON.stringify([nameAnswer({ id: "lane", name: null, found: false }), nameAnswer({ id: "lane", name: "Second" })]), rows()));
    expect(reading.names).toEqual([]);
    expect(reading.notFound).toBe(1);
  });

  // "`sure` missing counts as sure, a missing `source` shows as "none given", and a missing `kind` shows nothing."
  it("counts a missing 'sure' as sure and keeps 'sure' false as unsure", () => {
    const reading = readOf(readNames(JSON.stringify([
      { id: "lane", name: "Tianzifang", found: true },
      nameAnswer({ id: "corner", name: "Corner Café", sure: false }),
    ]), rows()));
    expect(reading.names.map((n) => [n.place, n.sure])).toEqual([["lane", true], ["corner", false]]);
  });

  it("carries no source or kind when the answer gives none", () => {
    const [found] = readOf(readNames(JSON.stringify([{ id: "lane", name: "Tianzifang", found: true, sure: true }]), rows())).names;
    expect(found?.source).toBeUndefined();
    expect(found?.kind).toBeUndefined();
  });

  it.each([
    ["text with no array", "Sorry, I could not search the web just now."],
    ["an empty array", "[]"],
    ["an array of nothing the app reads", JSON.stringify([1, "two", null, { what: "else" }])],
    ["text that is not JSON at all", "[[[ not json"],
    ["a single object rather than an array", JSON.stringify(nameAnswer({ id: "lane", name: "Tianzifang" }))],
  ])("says no list of names was found for %s", (_, text) => {
    expect(readNames(text, rows())).toEqual({ kind: "none" });
  });

  // "The app's own list pasted back holds no names."
  it("reads the list text it made itself as no names", () => {
    const reading = readNames(nameListText(rows()), rows());
    expect(reading.kind === "none" || reading.names.length === 0).toBe(true);
  });

  // "Google Takeout's saved places name points the app already has, so they are not read here."
  it("does not read Google Takeout's saved places", () => {
    const takeout = JSON.stringify({
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry: { type: "Point", coordinates: [121.4642, 31.208] }, properties: { Title: "Tianzifang" } }],
    });
    const reading = readNames(takeout, rows());
    expect(reading.kind === "none" || reading.names.length === 0).toBe(true);
  });
});

describe("readNames properties", () => {
  const anyAnswer = fc.record({
    id: fc.constantFrom("lane", "corner", "dropped", "garden", "nowhere"),
    name: fc.option(fc.constantFrom("Tianzifang", "", "Corner Café", "Harbour Steps"), { nil: null }),
    kind: fc.option(fc.constantFrom("Café", "Shopping lanes"), { nil: undefined }),
    found: fc.boolean(),
    source: fc.option(fc.webUrl(), { nil: null }),
    sure: fc.option(fc.boolean(), { nil: undefined }),
  });

  it("never fails on any text", () => {
    fc.assert(fc.property(fc.string(), (text) => {
      expect(["none", "read"]).toContain(readNames(text, rows()).kind);
    }));
  });

  it("gives at most one name per row, each a row still to name with a name, and accounts for every answer at most once", () => {
    fc.assert(fc.property(fc.array(anyAnswer, { maxLength: 8 }), fc.boolean(), (answers, wrap) => {
      const reading = readNames(wrap ? fencedJson(answers) : JSON.stringify(answers), rows());
      if (reading.kind === "none") return;
      const places = reading.names.map((n) => n.place);
      expect(new Set(places).size).toBe(places.length);
      for (const n of reading.names) {
        expect(rows().map((r) => r.id)).toContain(n.place);
        expect(n.name.length).toBeGreaterThan(0);
        expect(typeof n.sure).toBe("boolean");
      }
      expect(reading.names.length + reading.notFound + reading.unmatched).toBeLessThanOrEqual(answers.length);
    }));
  });

  it("reads the same names wrapped in prose and a fence as bare", () => {
    fc.assert(fc.property(fc.array(anyAnswer, { maxLength: 8 }), (answers) => {
      expect(readNames(fencedJson(answers), rows())).toEqual(readNames(JSON.stringify(answers), rows()));
    }));
  });
});

describe("applyNames", () => {
  const placeIn = (c: TripContents, id: string) => c.places.find((p) => p.id === id);

  // "each place takes its name as a name the user gave, as a rename does: its source and point are
  // kept, its candidates dropped, and it has no provider identifier."
  it("names each accepted place, keeping its point and source, dropping candidates, with no provider identifier", () => {
    const named = applyNames(naming, [{ place: corner.id, name: "Corner Café" }, { place: dropped.id, name: "Harbour Steps" }]);
    const c = placeIn(named, "corner");
    expect(c).toMatchObject({ name: "Corner Café", source: "inferred", lat: corner.lat, lng: corner.lng });
    expect(c?.candidates).toBeUndefined();
    expect(c?.providerId).toBeUndefined();
    expect(placeIn(named, "dropped")).toMatchObject({ name: "Harbour Steps", source: "manual", lat: dropped.lat, lng: dropped.lng });
  });

  it("drops a provider identifier left on an unnamed place", () => {
    const cleared = place("cleared", { source: "search", providerId: "osm:N42" });
    const contents = trip([cleared], [log("c", 10, { placeId: cleared.id })], [photo("c", 10)]);
    expect(applyNames(contents, [{ place: cleared.id, name: "Our café" }]).places[0]?.providerId).toBeUndefined();
  });

  // "Not found and skipped places stay on the list, to try again."
  it("takes the named places off the list and leaves the rest on it", () => {
    const named = applyNames(naming, [{ place: lane.id, name: "Tianzifang" }]);
    expect(ids(placesToName(named))).toEqual(["corner", "dropped"]);
    expect(placeIn(named, "corner")).toEqual(corner);
    expect(placeIn(named, "garden")).toEqual(garden);
  });

  it("leaves every log, photo and the trip as they were", () => {
    const named = applyNames(naming, [{ place: lane.id, name: "Tianzifang" }]);
    expect(named.logs).toEqual(naming.logs);
    expect(named.photos).toEqual(naming.photos);
    expect(named.trip).toEqual(naming.trip);
  });

  it("changes nothing when nothing is accepted", () => {
    expect(applyNames(naming, [])).toEqual(naming);
  });

  // "Since only unnamed places are ever named by the app, no import or lookup renames it later."
  it("over any names accepted: names exactly those places, and no later lookup renames them", () => {
    const arbCandidate = fc.record({
      name: fc.string({ minLength: 1, maxLength: 5 }),
      tag: fc.constantFrom("amenity=cafe", "railway=station"),
      distanceMeters: fc.double({ min: 0, max: 75, noNaN: true }),
      providerId: fc.string({ minLength: 1, maxLength: 5 }).map((s) => `osm:N${s}`),
    });
    const placeIds = naming.places.map((p) => p.id);
    fc.assert(
      fc.property(
        fc.subarray(["lane", "corner", "dropped"] as PlaceId[]).chain((chosen) => fc.tuple(fc.constant(chosen), fc.array(fc.string({ minLength: 1, maxLength: 8 }).filter((s) => s.trim() !== ""), { minLength: chosen.length, maxLength: chosen.length }))),
        fc.array(arbCandidate, { maxLength: 6 }),
        ([chosen, names], found) => {
          const accepted = chosen.map((place, i) => ({ place, name: names[i] ?? "x" }));
          const named = applyNames(naming, accepted);
          expect(named.places.map((p) => p.id)).toEqual(placeIds);
          named.places.forEach((p, i) => {
            const before = naming.places[i];
            expect([p.lat, p.lng, p.source]).toEqual([before?.lat, before?.lng, before?.source]);
            const given = accepted.find((a) => a.place === p.id);
            if (given) expect(p.name).toBe(given.name);
            else expect(p).toEqual(before);
          });
          const looked = applyLookups(named, new Map(placeIds.map((id) => [id, found])));
          for (const a of accepted) expect(placeIn(looked, a.place)).toEqual(placeIn(named, a.place));
        },
      ),
    );
  });
});

// ---- No name needed: spec/features/photo-import.md, "Dealing with the to-do list", "Name places",
// "No name needed" ("Every row, with candidates or without, offers ... "No name needed" ...
// Tapping it saves at once: the row leaves the list, for every log at the place ... Undo puts the
// place back as it was, its row, its candidates, its counts and any lookup it was owed"; "It drops
// any lookup the place was owed, and the app never looks it up again, on its own or with "Look up
// again""; "photos that come to it later, from an import, a merge of logs or a log moved there,
// stay off the list with it"; "Naming the place, however it is named, ends the choice"), "Looking
// up names" (the mark clears when the user says it needs none), and the closing paragraph
// ("Whether a place is on the list is worked out from the place and its logs, never recorded on
// them, apart from the user's "No name needed""); spec/features/timeline.md, "Editing a log", "To
// do" (the box's Undo: "a place put back this way is owed no lookup"); spec/trip-format.md,
// `noNameNeeded: true` ("such a place is not looked up, whatever else it carries; ignored once the
// place has a name"). What a user sees of it is in tests/e2e/both-no-name-needed.spec.ts.
//
// Signatures, exported from src/domain/index.ts:
//   Place.noNameNeeded?: true
//   function toBeNamed(place: Place): boolean        // unnamed and not marked "No name needed"
//   function markNoNameNeeded(contents: TripContents, placeId: PlaceId): TripContents
//     // sets the mark, drops `lookUp`, keeps candidates; throws for an unknown or named place
//   function clearNoNameNeeded(contents: TripContents, placeId: PlaceId, restore?: { lookUp?: true }): TripContents
//     // removes the mark, with `restore.lookUp` owing the lookup again; the same contents when
//     // the place is not marked or has a name by now
describe("No name needed", () => {
  const placeIn = (c: TripContents, id: string) => c.places.find((p) => p.id === id);
  const spotC = { lat: 25.1, lng: 121.6 };
  const spotD = { lat: 25.2, lng: 121.7 };
  // A place taken from a train window, never asked about; a corner with candidates; a market owed a
  // lookup; a named garden.
  const trainView = place("window");
  const corner = place("corner", { ...spotB, candidates: [station, cafe] });
  const market = place("market", { ...spotC, lookUp: true });
  const garden = place("garden", { ...spotD, name: "Garden", source: "search" });
  const contents = trip(
    [trainView, corner, market, garden],
    [
      log("w1", 9, { placeId: trainView.id }),
      log("c1", 10, { placeId: corner.id }),
      log("m1", 11, { placeId: market.id }),
      log("g1", 12, { placeId: garden.id }),
      log("w2", 15, { placeId: trainView.id }),
    ],
    [photo("w1", 9), photo("c1", 10), photo("m1", 11), photo("g1", 12), photo("w2", 15)],
  );
  const marked = (c: TripContents, id: string) => markNoNameNeeded(c, id as PlaceId);

  describe("toBeNamed", () => {
    it("is true for an unnamed place not marked, with candidates or without", () => {
      expect(toBeNamed(trainView)).toBe(true);
      expect(toBeNamed(corner)).toBe(true);
      expect(toBeNamed(market)).toBe(true);
    });

    it("counts an empty name as none", () => {
      expect(toBeNamed(place("blank", { name: "" }))).toBe(true);
      expect(toBeNamed(place("blank", { name: "", noNameNeeded: true }))).toBe(false);
    });

    it("is false for an unnamed place the user said needs no name, whatever else it carries", () => {
      expect(toBeNamed(place("x", { noNameNeeded: true }))).toBe(false);
      expect(toBeNamed(place("x", { noNameNeeded: true, candidates: [station, cafe], lookUp: true }))).toBe(false);
    });

    it("is false for a named place, with a leftover mark or without", () => {
      expect(toBeNamed(garden)).toBe(false);
      expect(toBeNamed({ ...garden, noNameNeeded: true })).toBe(false);
    });
  });

  describe("markNoNameNeeded", () => {
    it("marks the place, keeping its point, source and candidates", () => {
      expect(placeIn(marked(contents, "corner"), "corner")).toEqual({ ...corner, noNameNeeded: true });
      expect(placeIn(marked(contents, "window"), "window")).toEqual({ ...trainView, noNameNeeded: true });
    });

    // "It drops any lookup the place was owed".
    it("drops a lookup the place was owed, leaving no key behind", () => {
      const after = placeIn(marked(contents, "market"), "market");
      expect(after).toEqual({ id: market.id, tripId, ...spotC, source: "inferred", noNameNeeded: true });
      expect(Object.keys(after ?? {})).not.toContain("lookUp");
    });

    // "the row leaves the list, for every log at the place".
    it("takes the place off the list for every log at it, and leaves the other places on it", () => {
      expect(ids(placesToName(contents))).toEqual(["window", "corner", "market"]);
      expect(ids(placesToName(marked(contents, "window")))).toEqual(["corner", "market"]);
    });

    it("changes nothing else: every other place, log, photo and the trip as they were", () => {
      const after = marked(contents, "corner");
      expect(after.places.filter((p) => p.id !== corner.id)).toEqual(contents.places.filter((p) => p.id !== corner.id));
      expect(after.logs).toEqual(contents.logs);
      expect(after.photos).toEqual(contents.photos);
      expect(after.trip).toEqual(contents.trip);
    });

    it("does not change the trip it is given", () => {
      const copy = structuredClone(contents);
      marked(contents, "market");
      expect(contents).toEqual(copy);
    });

    it("marking twice is marking once", () => {
      const once = marked(contents, "market");
      expect(marked(once, "market")).toEqual(once);
    });

    it("refuses a place the trip does not have, and a named place", () => {
      expect(() => marked(contents, "nowhere")).toThrow();
      expect(() => marked(contents, "garden")).toThrow();
    });
  });

  describe("clearNoNameNeeded", () => {
    // The edit form's box: "Undo puts the place back on the list at once, with its candidates ...
    // a place put back this way is owed no lookup".
    it("puts the place back on the list with its candidates, owed no lookup", () => {
      const back = clearNoNameNeeded(marked(contents, "corner"), corner.id);
      expect(placeIn(back, "corner")).toEqual(corner);
      expect(ids(placesToName(back))).toEqual(["window", "corner", "market"]);
      const market2 = clearNoNameNeeded(marked(contents, "market"), market.id);
      expect(placeIn(market2, "market")?.lookUp).toBeUndefined();
      expect(ids(placesOwedLookup(market2))).toEqual([]);
    });

    // The note's Undo: "Undo puts the place back as it was ... and any lookup it was owed".
    it("with the lookup to restore, puts the place back owed a lookup, as it was", () => {
      const back = clearNoNameNeeded(marked(contents, "market"), market.id, { lookUp: true });
      expect(placeIn(back, "market")).toEqual(market);
      expect(ids(placesOwedLookup(back))).toEqual(["market"]);
    });

    it("leaves no key behind", () => {
      const back = clearNoNameNeeded(marked(contents, "window"), trainView.id);
      expect(Object.keys(placeIn(back, "window") ?? {})).not.toContain("noNameNeeded");
    });

    it("gives back the same trip for a place not marked", () => {
      expect(clearNoNameNeeded(contents, trainView.id)).toBe(contents);
      expect(clearNoNameNeeded(contents, trainView.id, { lookUp: true })).toBe(contents);
    });

    // A name given meanwhile stands: the place is named, so there is nothing to put back.
    it("gives back the same trip for a place named by now, even carrying the mark", () => {
      const named = { ...contents, places: contents.places.map((p) => (p.id === garden.id ? { ...p, noNameNeeded: true as const } : p)) };
      expect(clearNoNameNeeded(named, garden.id, { lookUp: true })).toBe(named);
    });

    it("over any unnamed place: marking and then undoing with what it was owed gives it back exactly as it was", () => {
      fc.assert(
        fc.property(
          fc.record({ lookUp: fc.boolean(), candidates: fc.constantFrom<"none" | "empty" | "some">("none", "empty", "some"), source: fc.constantFrom<Place["source"]>("inferred", "manual", "search") }),
          (s) => {
            const before = place("spot", {
              source: s.source,
              ...(s.lookUp ? { lookUp: true as const } : {}),
              ...(s.candidates === "some" ? { candidates: [station, cafe] } : s.candidates === "empty" ? { candidates: [] } : {}),
            });
            const c = trip([before], [log("l", 10, { placeId: before.id })], [photo("l", 10)]);
            const after = markNoNameNeeded(c, before.id);
            expect(placesToName(after)).toEqual([]);
            const undone = clearNoNameNeeded(after, before.id, before.lookUp === true ? { lookUp: true } : undefined);
            expect(undone).toEqual(c);
          },
        ),
      );
    });
  });

  // "It drops any lookup the place was owed, and the app never looks it up again, on its own or
  // with "Look up again", since it is no longer on the list"; trip-format.md: "such a place is not
  // looked up, whatever else it carries".
  describe("a marked place is not looked up", () => {
    // As read from a file that carries both marks.
    const both = trip(
      [place("both", { lookUp: true, noNameNeeded: true }), place("plain", spotB)],
      [log("b", 10, { placeId: "both" as PlaceId }), log("p", 11, { placeId: "plain" as PlaceId })],
      [photo("b", 10), photo("p", 11)],
    );

    it("is not owed a lookup, even carrying the mark of one", () => {
      expect(ids(placesOwedLookup(both))).toEqual([]);
      expect(ids(placesOwedLookup(marked(contents, "market")))).toEqual([]);
    });

    it("is not looked up again, and 'Look up again' does not mark it", () => {
      const c = marked(contents, "window");
      expect(ids(placesToLookUpAgain(c))).toEqual(["market"]);
      expect(placeIn(markToLookUpAgain(c), "window")).toEqual({ ...trainView, noNameNeeded: true });
      expect(placeIn(markToLookUpAgain(c, new Set([trainView.id])), "window")).toEqual({ ...trainView, noNameNeeded: true });
      expect(markToLookUpAgain(c, new Set([trainView.id]))).toBe(c);
      expect(ids(placesToLookUpAgain(both))).toEqual(["plain"]);
    });

    // "Looking up names": a lookup "is applied to the trip as it is when the answer comes, so the
    // user's edits meanwhile stand".
    it("is left as it is by a lookup that answers for it, whatever it found", () => {
      for (const found of [[station], [station, cafe], []]) {
        const c = marked(contents, "market");
        const after = applyLookups(c, new Map([[market.id, found]]));
        expect(placeIn(after, "market")).toEqual(placeIn(c, "market"));
      }
    });

    it("is not given to an assistant to name", () => {
      expect(nameRows(marked(contents, "window")).map((r) => r.id)).toEqual(["corner", "market"]);
    });
  });

  // "Naming the place, however it is named, ends the choice ... A name cleared later puts the
  // place back on the list, as any cleared name does, since naming dropped the choice";
  // trip-format.md: "dropped when the place is named or its name is cleared".
  describe("naming ends the choice", () => {
    const withMarkedCorner = () => marked(contents, "corner");

    it("a chosen candidate names the place and drops the mark", () => {
      const after = placeIn(nameFromCandidate(withMarkedCorner(), corner.id, cafe.providerId), "corner");
      expect(after).toMatchObject({ name: "Fong Da Coffee" });
      expect(Object.keys(after ?? {})).not.toContain("noNameNeeded");
    });

    it("a rename names the place and drops the mark", () => {
      const after = placeIn(renamePlace(withMarkedCorner(), corner.id, "Corner café"), "corner");
      expect(after).toMatchObject({ name: "Corner café" });
      expect(Object.keys(after ?? {})).not.toContain("noNameNeeded");
    });

    it("an assistant's name names the place and drops the mark", () => {
      const after = placeIn(applyNames(withMarkedCorner(), [{ place: corner.id, name: "Corner café" }]), "corner");
      expect(after).toMatchObject({ name: "Corner café" });
      expect(Object.keys(after ?? {})).not.toContain("noNameNeeded");
    });

    it("a name cleared after naming puts the place back on the list", () => {
      const renamed = renamePlace(withMarkedCorner(), corner.id, "Corner café");
      const cleared = renamePlace(renamed, corner.id, "");
      expect(ids(placesToName(cleared))).toContain("corner");
      expect(placeIn(cleared, "corner")?.noNameNeeded).toBeUndefined();
    });
  });

  // "The choice is about the place, not its photos: photos that come to it later, from an import,
  // a merge of logs or a log moved there, stay off the list with it".
  describe("photos that come to a marked place later", () => {
    const reading = (hash: string, hour: number, spot: { lat: number; lng: number }): PhotoReading => ({
      contentHash: hash.repeat(64),
      capturedAt: { year: 2026, month: 10, day: 1, hour, minute: 0, second: 0 },
      offset: plus8,
      coords: { kind: "present", ...spot },
      modifiedAt: 0,
    });

    it("from an import, leave it off the list and marked", () => {
      const before = importPhotos(trip([], [], []), [reading("a", 10, spotA)], 1_000).contents;
      const placeId = before.places[0]?.id;
      if (placeId === undefined) throw new Error("the import made no place");
      const dismissed = markNoNameNeeded(before, placeId);
      const after = importPhotos(dismissed, [reading("b", 17, spotA)], 2_000).contents;
      expect(after.places).toHaveLength(1);
      expect(after.photos).toHaveLength(2);
      expect(after.places[0]?.noNameNeeded).toBe(true);
      expect(placesToName(after)).toEqual([]);
    });

    it("from a log moved there, leave it off the list and marked", () => {
      const c = marked(contents, "window");
      const moved = editLog(c, { logId: "c1" as LogId, time: { kind: "kept" }, place: { kind: "existing", id: trainView.id }, moves: [] }, { newPlace: () => "np" as PlaceId, newLog: () => "nl" as LogId }, 9_000);
      expect(ids(placesToName(moved))).not.toContain("window");
      expect(placeIn(moved, "window")?.noNameNeeded).toBe(true);
    });

    it("from a merge of logs, leave it off the list and marked", () => {
      const c = marked(contents, "window");
      const { contents: merged } = mergeLogs(c, ["w1" as LogId, "c1" as LogId], trainView.id);
      expect(ids(placesToName(merged))).not.toContain("window");
      expect(placeIn(merged, "window")?.noNameNeeded).toBe(true);
    });
  });

  it("over any trip: lists exactly the unnamed, unmarked places with an untitled log holding photos, and no marked place is owed or looked up again", () => {
    const spotsOf = [spotA, spotB, spotC, spotD];
    const arbitraryPlace = fc.record({
      name: fc.option(fc.constantFrom("", "Our hotel"), { nil: undefined }),
      lookUp: fc.boolean(),
      noNameNeeded: fc.boolean(),
      withCandidates: fc.boolean(),
    });
    fc.assert(
      fc.property(
        fc.array(arbitraryPlace, { minLength: 1, maxLength: 4 }),
        fc.array(fc.record({ at: fc.nat(3), hour: fc.integer({ min: 6, max: 22 }), photos: fc.nat(2), titled: fc.boolean() }), { maxLength: 6 }),
        (placeSpecs, logSpecs) => {
          const places = placeSpecs.map((s, i) =>
            place(`p${String(i)}`, {
              ...spotsOf[i],
              ...(s.name === undefined ? {} : { name: s.name }),
              ...(s.lookUp ? { lookUp: true as const } : {}),
              ...(s.noNameNeeded ? { noNameNeeded: true as const } : {}),
              ...(s.withCandidates ? { candidates: [station, cafe] } : {}),
            }),
          );
          const logs = logSpecs.map((s, i) => {
            const at = places[s.at % places.length];
            return log(`l${String(i)}`, s.hour, { ...(at ? { placeId: at.id } : {}), ...(s.titled ? { title: "A title" } : {}) });
          });
          const photos = logSpecs.flatMap((s, i) => Array.from({ length: s.photos }, () => photo(`l${String(i)}`, s.hour)));
          const c = trip(places, logs, photos);
          const counting = new Set(logs.filter((l, i) => (logSpecs[i]?.photos ?? 0) > 0 && l.title === undefined).map((l) => l.placeId));
          const expected = places.filter((p) => (p.name ?? "") === "" && p.noNameNeeded !== true && counting.has(p.id)).map((p) => p.id).sort();
          expect([...ids(placesToName(c))].sort()).toEqual(expected);
          for (const p of placesToName(c)) expect(toBeNamed(p)).toBe(true);
          const markedIds = places.filter((p) => p.noNameNeeded === true).map((p) => p.id);
          for (const p of [...placesOwedLookup(c), ...placesToLookUpAgain(c)]) expect(markedIds).not.toContain(p.id);
          for (const p of markToLookUpAgain(c).places) if (p.noNameNeeded === true) expect(p).toEqual(placeIn(c, p.id));
        },
      ),
    );
  });
});

// ---- Stops of a group: spec/features/photo-import.md, "Name places", "Stops of a group": rows
// whose place's logs counting for it are all stops of one group, when there are two or more such
// rows, show as one row where the first of them would be; "A place with a counting log outside the
// group keeps its own row"; "Fine as is" says "No name needed" for every place of the row at once.
// What groups are is in groups.test.ts.

describe("nameRowsByGroup and markGroupNoNameNeeded", () => {
  const u0 = place("u0", { lat: 25.01 });
  const u1 = place("u1", { lat: 25.02 });
  const u2 = place("u2", { lat: 25.03 });
  const u3 = place("u3", { lat: 25.04 });
  const u4 = place("u4", { lat: 25.05 });
  const garden = place("garden", { ...spotB, name: "Garden", source: "search" });
  // w at u0, before the group; s1 to s4, the group's stops at u1, u2, u3 and u1 again; x at u4 and
  // g at the named garden, after it.
  const base = trip(
    [u0, u1, u2, u3, u4, garden],
    [
      log("w", 9, { placeId: u0.id }),
      log("s1", 10, { placeId: u1.id }),
      log("s2", 11, { placeId: u2.id }),
      log("s3", 12, { placeId: u3.id }),
      log("s4", 13, { placeId: u1.id }),
      log("x", 14, { placeId: u4.id }),
      log("g", 15, { placeId: garden.id }),
    ],
    [photo("w", 9), photo("s1", 10), photo("s2", 11), photo("s3", 12), photo("s4", 13), photo("x", 14), photo("g", 15)],
  );
  const withGroup = (c: TripContents, ...logIds: string[]): TripContents => ({ ...c, groups: [{ id: "fc" as GroupId, tripId, name: "故宫博物院", logIds: logIds as LogId[] }] });
  /** Each item as ["place", its place] or ["group", its id, its rows' places, its logs]. */
  const items = (c: TripContents) =>
    nameRowsByGroup(c).map((item) => (item.kind === "place" ? ["place", item.row.id] : ["group", item.group.id, item.rows.map((r) => r.id), item.logs.map((l) => l.id)]));
  const plusLog = (c: TripContents, l: Log, withPhoto: boolean): TripContents => ({ ...c, logs: [...c.logs, l], photos: withPhoto ? [...c.photos, photo(l.id, 16)] : c.photos });

  it("collapses the rows whose places' counting logs are all stops of one group into one row, where the first of them would be", () => {
    expect(items(withGroup(base, "s1", "s4"))).toEqual([
      ["place", "u0"],
      ["group", "fc", ["u1", "u2", "u3"], ["s1", "s2", "s3", "s4"]],
      ["place", "u4"],
    ]);
  });

  it("keeps the row of a place with a counting log outside the group", () => {
    const outside = plusLog(withGroup(base, "s1", "s4"), log("y", 16, { placeId: u2.id }), true);
    expect(items(outside)).toEqual([
      ["place", "u0"],
      ["group", "fc", ["u1", "u3"], ["s1", "s3", "s4"]],
      ["place", "u2"],
      ["place", "u4"],
    ]);
  });

  it("still collapses a place whose log outside the group does not count: titled, or without photos", () => {
    const titled = plusLog(withGroup(base, "s1", "s4"), log("y", 16, { placeId: u2.id, title: "Back again" }), true);
    const bare = plusLog(withGroup(base, "s1", "s4"), log("y", 16, { placeId: u2.id }), false);
    for (const c of [titled, bare]) expect(items(c)[1]).toEqual(["group", "fc", ["u1", "u2", "u3"], ["s1", "s2", "s3", "s4"]]);
  });

  it("shows the usual row when only one row's place is all stops of the group", () => {
    const c = withGroup(base, "x", "g");
    expect(items(c)).toEqual(nameRows(c).map((r) => ["place", r.id]));
  });

  it("shows the usual rows when the trip has no group, as after Ungroup", () => {
    expect(items(base)).toEqual(nameRows(base).map((r) => ["place", r.id]));
  });

  // "The heading of "Name places" still counts places": every row is there, collapsed or not.
  it("holds every row of the list, collapsed or not", () => {
    const c = withGroup(base, "s1", "s4");
    const all = nameRowsByGroup(c).flatMap((item) => (item.kind === "place" ? [item.row] : item.rows));
    expect([...all].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...nameRows(c)].sort((a, b) => a.id.localeCompare(b.id)));
  });

  it("says no name is needed for every place of the row at once, as for each place", () => {
    const c = withGroup(base, "s1", "s4");
    const placeIds = ["u1", "u2", "u3"] as PlaceId[];
    const marked = markGroupNoNameNeeded(c, placeIds);
    expect(marked).toEqual(placeIds.reduce((acc, id) => markNoNameNeeded(acc, id), c));
    expect(items(marked)).toEqual([
      ["place", "u0"],
      ["place", "u4"],
    ]);
  });
});
