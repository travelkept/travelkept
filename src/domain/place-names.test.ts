import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  chooseName,
  editLog,
  importPhotos,
  instantFromWallClock,
  nameFromCandidate,
  nameImportedPlaces,
  placesMadeBy,
  placesToName,
  renamePlace,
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

// Naming the places an import makes from nearby points of interest:
// spec/features/photo-import.md, "Placing photos" (the new-place bullets), "After import" (the
// to-do list, "places an import made that have candidates") and "Dealing with the to-do list",
// "Name places"; spec/features/map.md, "Editing a place" (naming drops the candidates);
// spec/open-questions.md, "When one nearby candidate is clearly the likely one" (the first rule:
// exactly one candidate within 30 m). What a user sees of it is in
// tests/e2e/both-place-names.spec.ts; asking the service during an import is in
// tests/run-import.test.ts.
//
// Signatures, exported from src/domain/index.ts (the file is src/domain/place-names.ts):
//
//   interface PoiCandidate { name: string; tag: string /* "amenity=cafe" */; distanceMeters: number; providerId: string /* "osm:N123" */ }
//   Place.candidates?: PoiCandidate[]
//   function chooseName(candidates: readonly PoiCandidate[]):
//     { kind: "named"; candidate: PoiCandidate } | { kind: "choose"; candidates: PoiCandidate[] } | { kind: "none" }
//   function placesToName(contents: TripContents): Place[]          // ordered by first visit
//   function placesMadeBy(before: TripContents, after: TripContents): Place[] // in time order of first log
//   function nameImportedPlaces(contents: TripContents, found: ReadonlyMap<PlaceId, PoiCandidate[]>): TripContents
//   function nameFromCandidate(contents: TripContents, placeId: PlaceId, providerId: string): TripContents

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
  // "When exactly one candidate is within 30 m, it is clearly the likely one and the place takes its name."
  it("names the place after the only candidate within 30 m, whatever lies farther off", () => {
    expect(chooseName([far, station])).toEqual({ kind: "named", candidate: station });
  });

  it("counts a candidate at exactly 30 m as within 30 m", () => {
    const edge = candidate("Edge Café", 30);
    expect(chooseName([edge, far])).toEqual({ kind: "named", candidate: edge });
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

  it("over any candidates: names iff exactly one is within 30 m, else offers at most five of them, nearest first", () => {
    const arb = fc.record({
      name: fc.stringMatching(/^[a-z]{1,6}$/),
      tag: fc.constantFrom("amenity=cafe", "railway=station", "tourism=attraction", "leisure=park"),
      distanceMeters: fc.oneof(fc.constantFrom(0, 30, 30.000001, 75), fc.double({ min: 0, max: 75, noNaN: true })),
      providerId: fc.string({ minLength: 1, maxLength: 6 }).map((s) => `osm:N${s}`),
    });
    fc.assert(
      fc.property(fc.array(arb, { maxLength: 12 }), (candidates) => {
        const result = chooseName(candidates);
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

describe("placesToName", () => {
  const listed = place("listed", { candidates: [station, cafe] });

  // "Name places": "One row per place an import made that has no name and has candidates".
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

  it("does not list an unnamed place without candidates", () => {
    const bare = place("bare");
    const empty = place("empty", { ...spotB, candidates: [] });
    const contents = trip([bare, empty], [log("a", 10, { placeId: bare.id }), log("b", 11, { placeId: empty.id })], [photo("a", 10), photo("b", 11)]);
    expect(placesToName(contents)).toEqual([]);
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

describe("nameImportedPlaces", () => {
  const a = place("a");
  const b = place("b", spotB);
  const contents = trip([a, b], [log("la", 10, { placeId: a.id }), log("lb", 16, { placeId: b.id })], [photo("la", 10), photo("lb", 16, { coords: { kind: "present", ...spotB } })]);

  it("names a place after its one clear candidate, keeping its point and source, with the candidate's identifier", () => {
    const named = nameImportedPlaces(contents, new Map([[a.id, [station, far]]]));
    const after = named.places.find((p) => p.id === a.id);
    expect(after).toMatchObject({ name: "Ximen Station", providerId: "osm:N1001", source: "inferred", lat: spotA.lat, lng: spotA.lng });
    expect(after?.candidates ?? []).toEqual([]);
    expect(placesToName(named)).toEqual([]);
  });

  it("keeps the nearest candidates, unnamed, so the place is on the list to name", () => {
    const named = nameImportedPlaces(contents, new Map([[a.id, [far, cafe, station]]]));
    const after = named.places.find((p) => p.id === a.id);
    expect(after?.name).toBeUndefined();
    expect(after?.providerId).toBeUndefined();
    expect(after?.candidates).toEqual([station, cafe, far]);
    expect(after).toMatchObject({ source: "inferred", lat: spotA.lat, lng: spotA.lng });
    expect(ids(placesToName(named))).toEqual(["a"]);
  });

  it("leaves a place with no candidates unnamed, as it was", () => {
    const named = nameImportedPlaces(contents, new Map([[a.id, []]]));
    expect(named.places.find((p) => p.id === a.id)).toEqual(a);
  });

  it("leaves a place nothing was found for as it was, and every log and photo", () => {
    const named = nameImportedPlaces(contents, new Map([[a.id, [station]]]));
    expect(named.places.find((p) => p.id === b.id)).toEqual(b);
    expect(named.logs).toEqual(contents.logs);
    expect(named.photos).toEqual(contents.photos);
    expect(named.trip).toEqual(contents.trip);
  });

  // "an import only ever names a place it made, so it never overwrites the user's" (map.md, "Editing a place").
  it("never renames a place that has a name", () => {
    const hotel = place("hotel", { name: "Our hotel", source: "inferred" });
    const withHotel = trip([hotel], [log("h", 10, { placeId: hotel.id })], [photo("h", 10)]);
    expect(nameImportedPlaces(withHotel, new Map([[hotel.id, [station]]])).places).toEqual([hotel]);
    expect(nameImportedPlaces(withHotel, new Map([[hotel.id, [station, cafe]]])).places).toEqual([hotel]);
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
        const named = nameImportedPlaces(contents, found);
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

  it("refuses a candidate the place does not offer, and a place that is not there", () => {
    expect(nameFromCandidate(contents, toName.id, "osm:N1002").places[0]?.name).toBe("Fong Da Coffee");
    expect(() => nameFromCandidate(contents, toName.id, "osm:N9999")).toThrow();
    expect(() => nameFromCandidate(contents, "nowhere" as PlaceId, "osm:N1002")).toThrow();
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
