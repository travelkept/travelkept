import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importPhotos, type Group, type GroupId, type LogId, type Photo, type PhotoId, type PlaceId, type TripContents, type TripId, type Zone } from "../domain";
import { findPhotoFile, photoBaseName } from "./photo-names";
import { readTripFile, writeTripFile, type TripFile } from "./trip-file";

// Unit tests for the rules with many cases; what a user sees of them is in
// tests/e2e/both-stored-trip.spec.ts.

const tripId = "trip-1" as TripId;
const hash = "3f9a1c2e04d7".padEnd(64, "0");
const tokyo = { kind: "iana", name: "Asia/Tokyo" } as const;
const plus9 = { kind: "offset", minutes: 540 } as const;
const at = { instant: Date.UTC(2026, 9, 22, 4, 21, 19), zone: plus9, zoneSource: "metadata" } as const;

const photo: Photo = {
  id: "photo-1" as PhotoId,
  tripId,
  logId: "log-1" as LogId,
  contentHash: hash,
  time: at,
  timeSource: "metadata",
  coords: { kind: "present", lat: 34.685, lng: 135.843 },
};
const contents: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: tokyo },
  places: [{ id: "place-1" as PlaceId, tripId, lat: 34.685, lng: 135.843, name: "Nara Park", source: "inferred" }],
  logs: [
    { id: "log-1" as LogId, tripId, time: at, createdAt: Date.UTC(2026, 10, 1), placeId: "place-1" as PlaceId, description: "Deer" },
    // What an import left on a log (spec/trip-format.md, "trip.json").
    { id: "log-3" as LogId, tripId, time: at, createdAt: Date.UTC(2026, 10, 1), todo: ["no-place", "time-from-file"] },
  ],
  // An import marks how a photo's place was estimated on the photo, not its log.
  photos: [photo, { ...photo, id: "photo-2" as PhotoId, contentHash: "b".repeat(64), coords: { kind: "absent" }, estimated: "neighbours" }],
};
const file: TripFile = { contents, unknown: new Map() };

type Json = Record<string, unknown>;
/** The first item of a list in the written JSON. */
const first = (json: Json, list: string) => (json[list] as Json[])[0] ?? {};

/** Writes the trip, lets `edit` change the JSON, and reads it back. */
function roundTrip(edit: (json: Json) => void = () => undefined) {
  const json = JSON.parse(writeTripFile(file)) as Json;
  edit(json);
  return readTripFile(JSON.stringify(json));
}

describe("trip.json", () => {
  it("reads back exactly what it wrote", () => {
    expect(roundTrip()).toEqual({ ok: true, file });
  });

  it("writes times and zones for people to read", () => {
    const text = writeTripFile(file);
    expect(text).toContain('\n  "schemaVersion": 2,\n');
    expect(text).toContain('"instant": "2026-10-22T04:21:19Z"');
    expect(text).toContain('"zone": "+09:00"');
    expect(text).toContain('"zoneSource": "metadata"');
    expect(text).toContain('"homeZone": "Asia/Tokyo"');
  });

  it("accepts whatever it writes, and writes it again unchanged", () => {
    fc.assert(
      fc.property(tripContents, (generated) => {
        const text = writeTripFile({ contents: generated, unknown: new Map() });
        const read = readTripFile(text);
        if (!read.ok) throw new Error(read.detail);
        expect(writeTripFile(read.file)).toBe(text);
      }),
    );
  });

  it("writes how a photo's place was estimated, and why a log is on the to-do list", () => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    const logs = json.logs as Json[];
    const photos = json.photos as Json[];
    expect(logs[0]).not.toHaveProperty("todo");
    expect(logs[1]?.todo).toEqual(["no-place", "time-from-file"]);
    expect(logs.every((l) => !("estimated" in l))).toBe(true);
    expect(photos[0]).not.toHaveProperty("estimated");
    expect(photos[1]?.estimated).toBe("neighbours");
  });

  // spec/trip-format.md, "Changing the format": a field whose values can grow.
  it("reads an estimate or to-do reason a newer app wrote as a generic one, and writes it back as it was", () => {
    const read = roundTrip((j) => {
      Object.assign(first(j, "logs"), { todo: ["no-place", "choose-place"] });
      Object.assign(first(j, "photos"), { estimated: "from-history" });
    });
    if (!read.ok) throw new Error(read.detail);
    expect(read.file.contents.logs[0]).toMatchObject({ todo: ["no-place", "other"] });
    expect(read.file.contents.photos[0]).toMatchObject({ estimated: "other" });
    const again = JSON.parse(writeTripFile(read.file)) as Json;
    expect(first(again, "logs").todo).toEqual(["no-place", "choose-place"]);
    expect(first(again, "photos").estimated).toBe("from-history");
  });

  // spec/trip-format.md, "trip.json": `neighbours`, or `history` for location history
  // (spec/features/location-history.md, "Marks").
  it("writes and reads a photo placed from location history as estimated from history", () => {
    const fromHistory = { ...file, contents: { ...contents, photos: contents.photos.map((p, i) => (i === 1 ? { ...p, estimated: "history" as const } : p)) } };
    const text = writeTripFile(fromHistory);
    const photos = (JSON.parse(text) as Json).photos as Json[];
    expect(photos[0]).not.toHaveProperty("estimated");
    expect(photos[1]?.estimated).toBe("history");
    expect(readTripFile(text)).toEqual({ ok: true, file: fromHistory });
  });

  // spec/trip-format.md, "trip.json": `set-time` for a log placed from the time the user set
  // (spec/features/photo-import.md, "A time the user sets on a log with no place").
  it("writes and reads a photo placed from the time the user set as estimated from that time", () => {
    const fromSetTime = { ...file, contents: { ...contents, photos: contents.photos.map((p, i) => (i === 1 ? { ...p, estimated: "set-time" as const } : p)) } };
    const text = writeTripFile(fromSetTime);
    const photos = (JSON.parse(text) as Json).photos as Json[];
    expect(photos[0]).not.toHaveProperty("estimated");
    expect(photos[1]?.estimated).toBe("set-time");
    expect(readTripFile(text)).toEqual({ ok: true, file: fromSetTime });
  });

  it("writes a to-do list the app changed as changed, not the newer app's value it replaced", () => {
    const read = roundTrip((j) => {
      Object.assign(first(j, "logs"), { todo: ["choose-place"] });
    });
    if (!read.ok) throw new Error(read.detail);
    const edited = { ...read.file, contents: { ...read.file.contents, logs: read.file.contents.logs.map((l, i) => (i === 0 ? { ...l, todo: ["no-place" as const] } : l)) } };
    expect(first(JSON.parse(writeTripFile(edited)) as Json, "logs").todo).toEqual(["no-place"]);
  });

  // spec/trip-format.md, "Changing the format", across an import: a later import moves a photo an
  // earlier one left unplaced into the log it is estimated into. What a newer app added to the
  // photo goes with it, and the mark is written on the photo.
  it("writes a photo an import moved and estimated with its new log and mark, keeping what a newer app added to it", () => {
    const tenTwenty = { ...at, instant: Date.UTC(2026, 9, 1, 1, 20) };
    const tenForty = { ...at, instant: Date.UTC(2026, 9, 1, 1, 40) };
    const neighbourPhoto = (id: string, logId: string, hashChar: string, t: typeof at, coords: Photo["coords"]): Photo => ({
      id: id as PhotoId, tripId, logId: logId as LogId, contentHash: hashChar.repeat(64), time: t, timeSource: "metadata", coords,
    });
    const before: TripContents = {
      ...contents,
      logs: [
        { id: "waiting" as LogId, tripId, time: tenTwenty, createdAt: 0, todo: ["no-place"] },
        { id: "after" as LogId, tripId, time: tenForty, createdAt: 0, placeId: "place-1" as PlaceId },
      ],
      photos: [
        neighbourPhoto("p-waiting", "waiting", "b", tenTwenty, { kind: "absent" }),
        neighbourPhoto("p-after", "after", "c", tenForty, { kind: "present", lat: 34.685, lng: 135.843 }),
      ],
    };
    const json = JSON.parse(writeTripFile({ contents: before, unknown: new Map() })) as Json;
    Object.assign(first(json, "photos"), { keptAs: "reduced" });
    const read = readTripFile(JSON.stringify(json));
    if (!read.ok) throw new Error(read.detail);

    // The neighbour before it, at the same place 40 minutes before the one after.
    const result = importPhotos(
      read.file.contents,
      [{ contentHash: "a".repeat(64), capturedAt: { year: 2026, month: 10, day: 1, hour: 10, minute: 0, second: 0 }, offset: plus9, coords: { kind: "present", lat: 34.685, lng: 135.843 }, modifiedAt: 0 }],
      Date.UTC(2026, 10, 2),
    );

    const written = JSON.parse(writeTripFile({ contents: result.contents, unknown: read.file.unknown })) as { logs: Json[]; photos: Json[] };
    const moved = written.photos.find((p) => p.id === "p-waiting");
    const neighbour = written.photos.find((p) => p.contentHash === "a".repeat(64));
    expect(moved).toMatchObject({ logId: neighbour?.logId, estimated: "neighbours", keptAs: "reduced" });
    expect(written.logs.map((l) => l.id)).not.toContain("waiting");
    expect(readTripFile(JSON.stringify(written)).ok).toBe(true);
  });

  it("does not write empty text, and reads it as absent", () => {
    const empty = { ...contents, places: [{ ...contents.places[0], name: "" }], logs: [{ ...contents.logs[0], description: "" }] } as TripContents;
    const text = writeTripFile({ contents: empty, unknown: new Map() });
    expect(text).not.toContain('"name": ""');
    expect(text).not.toContain('"description": ""');
    const read = roundTrip((j) => Object.assign(first(j, "places"), { name: "" }));
    expect(read.ok && read.file.contents.places[0]?.name).toBeUndefined();
  });

  it("keeps fields it does not know, wherever they are, when writing back", () => {
    const read = roundTrip((j) => {
      j.top = 1;
      Object.assign(j.trip as Json, { cover: "p1" });
      Object.assign(first(j, "places"), { providerId: "ChIJ" });
      Object.assign(first(j, "logs"), { changedAt: "2026-11-05T08:00:00Z" });
      Object.assign(first(j, "logs").time as Json, { accuracy: 5 });
      Object.assign(first(j, "photos"), { keptAs: "reduced" });
      Object.assign(first(j, "photos").coords as Json, { altitude: 12 });
    });
    if (!read.ok) throw new Error(read.detail);
    const again = JSON.parse(writeTripFile(read.file)) as Json;
    expect(again.top).toBe(1);
    expect((again.trip as Json).cover).toBe("p1");
    expect(first(again, "places").providerId).toBe("ChIJ");
    expect(first(again, "logs").changedAt).toBe("2026-11-05T08:00:00Z");
    expect((first(again, "logs").time as Json).accuracy).toBe(5);
    expect(first(again, "photos").keptAs).toBe("reduced");
    expect((first(again, "photos").coords as Json).altitude).toBe(12);
  });

  it("refuses a schema version newer than 2 without reading it", () => {
    expect(roundTrip((j) => (j.schemaVersion = 3))).toMatchObject({ ok: false, reason: "newer-version" });
  });

  it.each<[string, (json: Json) => void, string]>([
    ["text that is not JSON", () => undefined, "not JSON"],
    ["a missing version", (j) => delete j.schemaVersion, "schemaVersion"],
    ["a trip that is not an object", (j) => (j.trip = "Japan"), "trip"],
    ["places that are not a list", (j) => (j.places = {}), "places"],
    ["a local time without Z", (j) => Object.assign(first(j, "logs"), { createdAt: "2026-11-01T00:00:00" }), "logs[0].createdAt"],
    ["an unknown zone", (j) => Object.assign(j.trip as Json, { homeZone: "Mars/Olympus" }), "trip.homeZone"],
    ["an offset no clock uses", (j) => Object.assign(first(j, "logs").time as Json, { zone: "+15:00" }), "logs[0].time.zone"],
    ["an unknown zone source", (j) => Object.assign(first(j, "logs").time as Json, { zoneSource: "guess" }), "logs[0].time.zoneSource"],
    ["a latitude past the pole", (j) => Object.assign(first(j, "places"), { lat: 91 }), "places[0].lat"],
    ["an unknown place source", (j) => Object.assign(first(j, "places"), { source: "guessed" }), "places[0].source"],
    ["a log at a missing place", (j) => Object.assign(first(j, "logs"), { placeId: "nowhere" }), "logs[0].placeId"],
    ["an estimate that is not text", (j) => Object.assign(first(j, "photos"), { estimated: 3 }), "photos[0].estimated"],
    ["to-do reasons that are not a list", (j) => Object.assign(first(j, "logs"), { todo: "no-place" }), "logs[0].todo"],
    ["a to-do reason that is not text", (j) => Object.assign(first(j, "logs"), { todo: [7] }), "logs[0].todo"],
    ["a photo of a missing log", (j) => Object.assign(first(j, "photos"), { logId: "nowhere" }), "photos[0].logId"],
    ["an unknown coordinates kind", (j) => Object.assign(first(j, "photos"), { coords: { kind: "guessed" } }), "photos[0].coords.kind"],
    ["a hash that is not SHA-256 hex", (j) => Object.assign(first(j, "photos"), { contentHash: "ABC" }), "photos[0].contentHash"],
    ["two photos with one content", (j) => (j.photos as Json[]).push({ ...first(j, "photos"), id: "photo-3" }), "photos[2].contentHash"],
    ["an identifier unsafe as a folder name", (j) => Object.assign(j.trip as Json, { id: "../x" }), "trip.id"],
    ["an identifier over 100 characters", (j) => Object.assign(first(j, "places"), { id: "p".repeat(101) }), "places[0].id"],
    ["an identifier used twice", (j) => (j.places as Json[]).push({ ...first(j, "places") }), "places[1].id"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const result = field === "not JSON" ? readTripFile("{") : roundTrip(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });
});

// spec/trip-format.md, "trip.json": a place keeps "the map provider's identifier for it if any";
// spec/features/map.md, "By name": it names the provider and the object (`osm:W336641107`).
describe("a place's provider identifier", () => {
  const searched: TripContents = {
    ...contents,
    places: [{ id: "place-1" as PlaceId, tripId, lat: 34.994303, lng: 135.7844389, name: "清水寺", providerId: "osm:W336641107", source: "search" }],
  };

  it("is written with the place and read back", () => {
    const text = writeTripFile({ contents: searched, unknown: new Map() });
    expect(first(JSON.parse(text) as Json, "places").providerId).toBe("osm:W336641107");
    expect(readTripFile(text)).toEqual({ ok: true, file: { contents: searched, unknown: new Map() } });
  });

  it("is not written for a place without one", () => {
    expect(first(JSON.parse(writeTripFile(file)) as Json, "places")).not.toHaveProperty("providerId");
  });

  it("refuses one that is not text, naming the field", () => {
    const json = JSON.parse(writeTripFile({ contents: searched, unknown: new Map() })) as Json;
    Object.assign(first(json, "places"), { providerId: 336641107 });
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain("places[0].providerId");
  });
});

// spec/trip-format.md, "trip.json": the places row keeps, "for an unnamed place an import made,
// the points of interest offered to name it (`candidates`: each one's name, kind as the
// provider's tag, distance in metres, provider identifier)"; spec/features/photo-import.md,
// "Placing photos", "Dealing with the to-do list", "Name places".
describe("a place's candidates to name it from", () => {
  const candidates = [
    { name: "Ximen Station", tag: "railway=station", distanceMeters: 18, providerId: "osm:N1001" },
    { name: "Fong Da Coffee", tag: "amenity=cafe", distanceMeters: 22.5, providerId: "osm:N1002" },
  ];
  const toName: TripContents = {
    ...contents,
    places: [{ id: "place-1" as PlaceId, tripId, lat: 25.0333, lng: 121.5, source: "inferred", candidates }],
  };

  it("are written with the place, each with its name, tag, distance and identifier, and read back", () => {
    const text = writeTripFile({ contents: toName, unknown: new Map() });
    expect(first(JSON.parse(text) as Json, "places").candidates).toEqual(candidates);
    expect(readTripFile(text)).toEqual({ ok: true, file: { contents: toName, unknown: new Map() } });
  });

  it("are not written for a place without any", () => {
    expect(first(JSON.parse(writeTripFile(file)) as Json, "places")).not.toHaveProperty("candidates");
  });

  it("keep what a newer app added to a candidate when written back", () => {
    const json = JSON.parse(writeTripFile({ contents: toName, unknown: new Map() })) as Json;
    const [firstCandidate] = first(json, "places").candidates as Json[];
    Object.assign(firstCandidate ?? {}, { openingHours: "Mo-Su 06:00-24:00" });
    const read = readTripFile(JSON.stringify(json));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.contents).toEqual(toName);
    const again = JSON.parse(writeTripFile(read.file)) as Json;
    expect((first(again, "places").candidates as Json[])[0]).toMatchObject({ openingHours: "Mo-Su 06:00-24:00" });
  });

  it.each<[string, (place: Json) => void, string]>([
    ["candidates that are not a list", (p) => (p.candidates = "Ximen Station"), "places[0].candidates"],
    ["a candidate with no name", (p) => delete (p.candidates as Json[])[0]?.name, "places[0].candidates[0].name"],
    ["a candidate whose tag is not text", (p) => Object.assign((p.candidates as Json[])[1] ?? {}, { tag: 3 }), "places[0].candidates[1].tag"],
    ["a candidate's distance that is not a number", (p) => Object.assign((p.candidates as Json[])[0] ?? {}, { distanceMeters: "18 m" }), "places[0].candidates[0].distanceMeters"],
    ["a negative distance", (p) => Object.assign((p.candidates as Json[])[0] ?? {}, { distanceMeters: -1 }), "places[0].candidates[0].distanceMeters"],
    ["a candidate's identifier that is not text", (p) => Object.assign((p.candidates as Json[])[0] ?? {}, { providerId: 1001 }), "places[0].candidates[0].providerId"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const json = JSON.parse(writeTripFile({ contents: toName, unknown: new Map() })) as Json;
    edit(first(json, "places"));
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });
});

// spec/trip-format.md, "trip.json": a place keeps, "for an unnamed place the app still owes a
// lookup of points of interest, `lookUp: true` (written only when true; absent in files from
// before it, which are read as owing none)"; spec/features/photo-import.md, "Name places",
// "Looking up names": "The mark is saved with the place".
describe("a place owed a lookup", () => {
  const owed: TripContents = {
    ...contents,
    places: [
      { id: "place-1" as PlaceId, tripId, lat: 25.0333, lng: 121.5, source: "inferred", lookUp: true },
      { id: "place-2" as PlaceId, tripId, lat: 25.0667, lng: 121.5, source: "manual" },
    ],
  };
  const owedFile: TripFile = { contents: owed, unknown: new Map() };

  it("is written with the place as lookUp: true and read back", () => {
    const text = writeTripFile(owedFile);
    expect(first(JSON.parse(text) as Json, "places").lookUp).toBe(true);
    expect(readTripFile(text)).toEqual({ ok: true, file: owedFile });
  });

  it("is not written for a place owed none", () => {
    const places = (JSON.parse(writeTripFile(owedFile)) as Json).places as Json[];
    expect(places[1]).not.toHaveProperty("lookUp");
    for (const p of (JSON.parse(writeTripFile(file)) as Json).places as Json[]) expect(p).not.toHaveProperty("lookUp");
  });

  // "absent in files from before it, which are read as owing none".
  it("is read as owing none from a file written before it", () => {
    const read = roundTrip();
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    for (const p of read.file.contents.places) expect(p.lookUp).toBeUndefined();
  });

  it("is kept beside the place's other fields and what a newer app added to it", () => {
    const json = JSON.parse(writeTripFile(owedFile)) as Json;
    Object.assign(first(json, "places"), { openingHours: "Mo-Su 06:00-24:00" });
    const read = readTripFile(JSON.stringify(json));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.contents).toEqual(owed);
    expect(first(JSON.parse(writeTripFile(read.file)) as Json, "places")).toMatchObject({ lookUp: true, openingHours: "Mo-Su 06:00-24:00" });
  });

  it.each<[string, unknown]>([
    ["false", false],
    ["text", "yes"],
    ["a number", 1],
    ["null", null],
  ])("refuses a mark that is %s, naming the field", (_, value) => {
    const json = JSON.parse(writeTripFile(owedFile)) as Json;
    Object.assign(first(json, "places"), { lookUp: value });
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain("places[0].lookUp");
  });

  it("accepts whatever it writes, and writes it again unchanged", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ owed: fc.boolean(), named: fc.boolean() }), { maxLength: 5 }), (specs) => {
        const places = specs.map((s, i) => ({
          id: `place-${String(i)}` as PlaceId,
          tripId,
          lat: 25 + i / 100,
          lng: 121.5,
          source: "inferred" as const,
          ...(s.named && { name: `Spot ${String(i)}` }),
          ...(s.owed && !s.named && { lookUp: true as const }),
        }));
        const f: TripFile = { contents: { ...contents, places, logs: [], photos: [] }, unknown: new Map() };
        const text = writeTripFile(f);
        const read = readTripFile(text);
        expect(read).toEqual({ ok: true, file: f });
        if (read.ok) expect(writeTripFile(read.file)).toBe(text);
      }),
    );
  });
});

// spec/trip-format.md, "trip.json": a place keeps, "for an unnamed place the user said needs no
// name ..., `noNameNeeded: true` (written only when true; such a place is not looked up, whatever
// else it carries; ignored once the place has a name, and dropped when the place is named or its
// name is cleared)"; spec/features/photo-import.md, "Name places", "No name needed": "The choice is
// saved with the place".
describe("a place the user said needs no name", () => {
  const passing: TripContents = {
    ...contents,
    places: [
      { id: "place-1" as PlaceId, tripId, lat: 25.0333, lng: 121.5, source: "inferred", noNameNeeded: true },
      { id: "place-2" as PlaceId, tripId, lat: 25.0667, lng: 121.5, source: "manual" },
    ],
  };
  const passingFile: TripFile = { contents: passing, unknown: new Map() };

  it("is written with the place as noNameNeeded: true and read back", () => {
    const text = writeTripFile(passingFile);
    expect(first(JSON.parse(text) as Json, "places").noNameNeeded).toBe(true);
    expect(readTripFile(text)).toEqual({ ok: true, file: passingFile });
  });

  it("is not written for a place the user did not mark", () => {
    const places = (JSON.parse(writeTripFile(passingFile)) as Json).places as Json[];
    expect(places[1]).not.toHaveProperty("noNameNeeded");
    for (const p of (JSON.parse(writeTripFile(file)) as Json).places as Json[]) expect(p).not.toHaveProperty("noNameNeeded");
  });

  it("is read as not marked from a file written before it", () => {
    const read = roundTrip();
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    for (const p of read.file.contents.places) expect(p.noNameNeeded).toBeUndefined();
  });

  // "such a place is not looked up, whatever else it carries": the file keeps what it carries.
  it("is kept beside a lookup mark, candidates and what a newer app added to the place", () => {
    const candidates = [{ name: "Ximen Station", tag: "railway=station", distanceMeters: 48, providerId: "osm:N1001" }];
    const both: TripFile = { contents: { ...passing, places: passing.places.map((p, i) => (i === 0 ? { ...p, lookUp: true as const, candidates } : p)) }, unknown: new Map() };
    const json = JSON.parse(writeTripFile(both)) as Json;
    Object.assign(first(json, "places"), { openingHours: "Mo-Su 06:00-24:00" });
    const read = readTripFile(JSON.stringify(json));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.contents).toEqual(both.contents);
    expect(first(JSON.parse(writeTripFile(read.file)) as Json, "places")).toMatchObject({ noNameNeeded: true, lookUp: true, openingHours: "Mo-Su 06:00-24:00" });
  });

  // "ignored once the place has a name": a file an older app or another device wrote may carry it
  // on a named place; it is read, not refused.
  it("is read on a named place, not refused", () => {
    const read = roundTrip((j) => Object.assign(first(j, "places"), { noNameNeeded: true }));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.contents.places[0]?.name).toBe("Nara Park");
  });

  it.each<[string, unknown]>([
    ["false", false],
    ["text", "yes"],
    ["a number", 1],
    ["null", null],
  ])("refuses a mark that is %s, naming the field", (_, value) => {
    const json = JSON.parse(writeTripFile(passingFile)) as Json;
    Object.assign(first(json, "places"), { noNameNeeded: value });
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain("places[0].noNameNeeded");
  });

  it("accepts whatever it writes, and writes it again unchanged", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ marked: fc.boolean(), owed: fc.boolean(), named: fc.boolean() }), { maxLength: 5 }), (specs) => {
        const places = specs.map((s, i) => ({
          id: `place-${String(i)}` as PlaceId,
          tripId,
          lat: 25 + i / 100,
          lng: 121.5,
          source: "inferred" as const,
          ...(s.named && { name: `Spot ${String(i)}` }),
          ...(s.owed && !s.named && { lookUp: true as const }),
          ...(s.marked && !s.named && { noNameNeeded: true as const }),
        }));
        const f: TripFile = { contents: { ...contents, places, logs: [], photos: [] }, unknown: new Map() };
        const text = writeTripFile(f);
        const read = readTripFile(text);
        expect(read).toEqual({ ok: true, file: f });
        if (read.ok) expect(writeTripFile(read.file)).toBe(text);
      }),
    );
  });
});

// spec/trip-format.md, "trip.json": a log records what the user set by hand, each written only
// when true; the trip records the gap that groups photos that cannot be placed, if the user chose
// one (0 is off; absent is five minutes).
describe("what the user set by hand", () => {
  const worked: TripContents = {
    ...contents,
    trip: { ...contents.trip, unplacedGapMinutes: 30 },
    logs: [
      { ...(contents.logs[0] as TripContents["logs"][number]), timeSetByUser: true, placeSetByUser: true, photosSetByUser: true },
      contents.logs[1] as TripContents["logs"][number],
    ],
  };
  const workedFile: TripFile = { contents: worked, unknown: new Map() };
  const written = (f: TripFile) => JSON.parse(writeTripFile(f)) as Json;

  it("is written and read back", () => {
    const json = written(workedFile);
    expect(first(json, "logs")).toMatchObject({ timeSetByUser: true, placeSetByUser: true, photosSetByUser: true });
    expect((json.trip as Json).unplacedGapMinutes).toBe(30);
    expect(readTripFile(writeTripFile(workedFile))).toEqual({ ok: true, file: workedFile });
  });

  it("is not written for a log the user did not set anything on, nor a gap the user did not choose", () => {
    const json = written(file);
    for (const l of json.logs as Json[]) {
      expect(l).not.toHaveProperty("timeSetByUser");
      expect(l).not.toHaveProperty("placeSetByUser");
      expect(l).not.toHaveProperty("photosSetByUser");
    }
    expect(json.trip).not.toHaveProperty("unplacedGapMinutes");
  });

  it("writes a gap turned off as 0 and reads it back as off, not as the default", () => {
    const off: TripFile = { contents: { ...contents, trip: { ...contents.trip, unplacedGapMinutes: 0 } }, unknown: new Map() };
    expect((written(off).trip as Json).unplacedGapMinutes).toBe(0);
    const read = readTripFile(writeTripFile(off));
    expect(read.ok && read.file.contents.trip.unplacedGapMinutes).toBe(0);
  });

  // A newer app may offer other gaps (photo-import.md, "Dealing with the to-do list").
  it("reads a gap other than the ones this app offers as it is", () => {
    const read = roundTrip((j) => Object.assign(j.trip as Json, { unplacedGapMinutes: 10 }));
    expect(read.ok && read.file.contents.trip.unplacedGapMinutes).toBe(10);
  });

  it.each<[string, (json: Json) => void, string]>([
    ["a time set by hand that is false", (j) => Object.assign(first(j, "logs"), { timeSetByUser: false }), "logs[0].timeSetByUser"],
    ["a time set by hand that is text", (j) => Object.assign(first(j, "logs"), { timeSetByUser: "yes" }), "logs[0].timeSetByUser"],
    ["a place set by hand that is a number", (j) => Object.assign(first(j, "logs"), { placeSetByUser: 1 }), "logs[0].placeSetByUser"],
    ["photos set by hand that are null", (j) => Object.assign(first(j, "logs"), { photosSetByUser: null }), "logs[0].photosSetByUser"],
    ["a negative gap", (j) => Object.assign(j.trip as Json, { unplacedGapMinutes: -5 }), "trip.unplacedGapMinutes"],
    ["a gap that is not whole minutes", (j) => Object.assign(j.trip as Json, { unplacedGapMinutes: 2.5 }), "trip.unplacedGapMinutes"],
    ["a gap that is text", (j) => Object.assign(j.trip as Json, { unplacedGapMinutes: "5" }), "trip.unplacedGapMinutes"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const result = roundTrip(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });
});

// spec/trip-format.md, "trip.json": the trip keeps "the cameras whose clock the user corrected or
// said was right (`cameraClocks`: each one's camera, as photos name it, and its correction in
// whole minutes, positive when the camera was behind, `0` when its clock is right; a camera at
// most once, and a correction beyond the 48 hours the app offers is read as written)"; each photo
// keeps "the camera that took it if its metadata named one".
describe("cameras and their clocks", () => {
  const SONY = "SONY ILCE-6000";
  const withCameras: TripContents = {
    ...contents,
    trip: { ...contents.trip, cameraClocks: [{ camera: SONY, offsetMinutes: 60 }, { camera: "Canon EOS R5", offsetMinutes: 0 }, { camera: "Google Pixel 8", offsetMinutes: -30 }] },
    // Each photo on its camera's clock is read with its camera's correction.
    photos: [{ ...photo, camera: "Google Pixel 8", clockApplied: -30 }, { ...(contents.photos[1] as Photo), camera: SONY, clockApplied: 60 }],
  };
  const camerasFile: TripFile = { contents: withCameras, unknown: new Map() };
  const written = (f: TripFile) => JSON.parse(writeTripFile(f)) as Json;
  /** Writes the trip with cameras, lets `edit` change the JSON, and reads it back. */
  function roundTripCameras(edit: (json: Json) => void) {
    const json = written(camerasFile);
    edit(json);
    return readTripFile(JSON.stringify(json));
  }

  it("are written and read back, a correction of none as 0", () => {
    const json = written(camerasFile);
    expect((json.trip as Json).cameraClocks).toEqual([
      { camera: SONY, offsetMinutes: 60 },
      { camera: "Canon EOS R5", offsetMinutes: 0 },
      { camera: "Google Pixel 8", offsetMinutes: -30 },
    ]);
    expect(first(json, "photos").camera).toBe("Google Pixel 8");
    expect(readTripFile(writeTripFile(camerasFile))).toEqual({ ok: true, file: camerasFile });
  });

  it("are not written for a trip with no corrections nor a photo with no camera", () => {
    const json = written(file);
    expect(json.trip).not.toHaveProperty("cameraClocks");
    for (const p of json.photos as Json[]) expect(p).not.toHaveProperty("camera");
    const none = written({ contents: { ...contents, trip: { ...contents.trip, cameraClocks: [] } }, unknown: new Map() });
    expect(none.trip).not.toHaveProperty("cameraClocks");
  });

  it("read a correction beyond 48 hours as written", () => {
    const read = roundTripCameras((j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: SONY, offsetMinutes: 5000 }] }));
    expect(read.ok && read.file.contents.trip.cameraClocks).toEqual([{ camera: SONY, offsetMinutes: 5000 }]);
  });

  it("read a photo's empty camera as none", () => {
    const read = roundTripCameras((j) => Object.assign(first(j, "photos"), { camera: "" }));
    expect(read.ok).toBe(true);
    expect(read.ok && read.file.contents.photos[0]?.camera).toBeUndefined();
  });

  it("keep what a newer app added to a camera's clock when written back", () => {
    const read = roundTripCameras((j) => Object.assign(((j.trip as Json).cameraClocks as Json[])[0] ?? {}, { serial: "1234" }));
    if (!read.ok) throw new Error(read.detail);
    expect(read.file.contents).toEqual(withCameras);
    expect((((written(read.file).trip as Json).cameraClocks as Json[])[0] ?? {}).serial).toBe("1234");
  });

  it("accept whatever they write, and write it again unchanged", () => {
    const name = fc.stringMatching(/^[A-Za-z0-9](?:[A-Za-z0-9 -]{0,14}[A-Za-z0-9])?$/);
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.record({ camera: name, offsetMinutes: fc.integer({ min: -100_000, max: 100_000 }) }), { selector: (c) => c.camera, maxLength: 4 }),
        fc.option(name, { nil: undefined }),
        (cameraClocks, camera) => {
          // Worked out when read, from the file's own corrections.
          const clockApplied = cameraClocks.find((c) => c.camera === camera)?.offsetMinutes ?? 0;
          const generated: TripContents = {
            ...contents,
            trip: { ...contents.trip, ...(cameraClocks.length > 0 && { cameraClocks }) },
            photos: [{ ...photo, ...(camera !== undefined && { camera, clockApplied }) }],
          };
          const text = writeTripFile({ contents: generated, unknown: new Map() });
          const read = readTripFile(text);
          if (!read.ok) throw new Error(read.detail);
          expect(read.file.contents).toEqual(generated);
          expect(writeTripFile(read.file)).toBe(text);
        },
      ),
    );
  });

  it.each<[string, (json: Json) => void, string]>([
    ["corrections that are not a list", (j) => Object.assign(j.trip as Json, { cameraClocks: { camera: SONY } }), "trip.cameraClocks"],
    ["a correction that is not an object", (j) => Object.assign(j.trip as Json, { cameraClocks: [60] }), "trip.cameraClocks[0]"],
    ["a correction with no camera", (j) => Object.assign(j.trip as Json, { cameraClocks: [{ offsetMinutes: 60 }] }), "trip.cameraClocks[0].camera"],
    ["a correction whose camera is empty", (j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: "", offsetMinutes: 60 }] }), "trip.cameraClocks[0].camera"],
    ["a correction whose camera is not text", (j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: 6000, offsetMinutes: 60 }] }), "trip.cameraClocks[0].camera"],
    ["a correction with no minutes", (j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: SONY }] }), "trip.cameraClocks[0].offsetMinutes"],
    ["a correction that is not whole minutes", (j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: SONY, offsetMinutes: 2.5 }] }), "trip.cameraClocks[0].offsetMinutes"],
    ["a correction that is text", (j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: SONY, offsetMinutes: "60" }] }), "trip.cameraClocks[0].offsetMinutes"],
    [
      "one camera corrected twice",
      (j) => Object.assign(j.trip as Json, { cameraClocks: [{ camera: SONY, offsetMinutes: 60 }, { camera: SONY, offsetMinutes: 0 }] }),
      "trip.cameraClocks[1].camera",
    ],
    ["a photo's camera that is not text", (j) => Object.assign(first(j, "photos"), { camera: 6000 }), "photos[0].camera"],
  ])("refuse %s, naming the field", (_, edit, field) => {
    const result = roundTripCameras(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });
});

// spec/trip-format.md, "trip.json": a log keeps "the place to find if it has no place (`toFind`:
// its name, and its area if any; a log with both a place and a place to find, as an older app can
// write by giving it a place, is read as having the place only, and an empty name as no place to
// find)"; spec/features/map.md, "Places without a point".
describe("a log's place to find", () => {
  const finding: TripContents = {
    ...contents,
    logs: [
      contents.logs[0] as TripContents["logs"][number],
      { id: "log-2" as LogId, tripId, time: { ...at, zone: tokyo, zoneSource: "trip" }, createdAt: Date.UTC(2026, 10, 1), toFind: { name: "Kissa Master", area: "Arashiyama" } },
      { id: "log-3" as LogId, tripId, time: at, createdAt: Date.UTC(2026, 10, 1), toFind: { name: "Tofu stall" } },
    ],
    photos: [photo],
  };
  const findingFile: TripFile = { contents: finding, unknown: new Map() };
  const written = () => JSON.parse(writeTripFile(findingFile)) as Json;
  const logAt = (json: Json, i: number) => (json.logs as Json[])[i] ?? {};
  /** Writes the trip with places to find, lets `edit` change the JSON, and reads it back. */
  function roundTripFinding(edit: (json: Json) => void) {
    const json = written();
    edit(json);
    return readTripFile(JSON.stringify(json));
  }
  const readLog = (result: ReturnType<typeof readTripFile>, i: number) => {
    if (!result.ok) throw new Error(result.detail);
    return result.file.contents.logs[i];
  };

  it("is written with its name and area, and read back", () => {
    const json = written();
    expect(logAt(json, 1).toFind).toEqual({ name: "Kissa Master", area: "Arashiyama" });
    expect(logAt(json, 2).toFind).toEqual({ name: "Tofu stall" });
    expect(readTripFile(writeTripFile(findingFile))).toEqual({ ok: true, file: findingFile });
  });

  it("is not written for a log without one", () => {
    expect(logAt(written(), 0)).not.toHaveProperty("toFind");
  });

  it("reads an empty name as no place to find", () => {
    const log = readLog(roundTripFinding((j) => Object.assign(logAt(j, 1), { toFind: { name: "", area: "Arashiyama" } })), 1);
    expect(log).not.toHaveProperty("toFind");
  });

  it("reads an empty area as none", () => {
    const log = readLog(roundTripFinding((j) => Object.assign(logAt(j, 1), { toFind: { name: "Kissa Master", area: "" } })), 1);
    expect(log?.toFind).toEqual({ name: "Kissa Master" });
  });

  it("is dropped from a log that also has a place, the place kept", () => {
    const log = readLog(roundTripFinding((j) => Object.assign(logAt(j, 0), { toFind: { name: "Nara Park" } })), 0);
    expect(log?.placeId).toBe("place-1");
    expect(log).not.toHaveProperty("toFind");
  });

  it("keeps what a newer app added to it when written back", () => {
    const read = roundTripFinding((j) => Object.assign(logAt(j, 1).toFind as Json, { hint: "near the bamboo grove" }));
    if (!read.ok) throw new Error(read.detail);
    expect(read.file.contents).toEqual(finding);
    expect((logAt(JSON.parse(writeTripFile(read.file)) as Json, 1).toFind as Json).hint).toBe("near the bamboo grove");
  });

  it.each<[string, (json: Json) => void, string]>([
    ["a place to find that is not an object", (j) => Object.assign(logAt(j, 1), { toFind: "Kissa Master" }), "logs[1].toFind"],
    ["a place to find that is a list", (j) => Object.assign(logAt(j, 1), { toFind: ["Kissa Master"] }), "logs[1].toFind"],
    ["a name that is not text", (j) => Object.assign(logAt(j, 1), { toFind: { name: 7 } }), "logs[1].toFind.name"],
    ["an area that is not text", (j) => Object.assign(logAt(j, 1), { toFind: { name: "Kissa Master", area: 3 } }), "logs[1].toFind.area"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const result = roundTripFinding(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });
});

// spec/trip-format.md, "trip.json": a log has "its own title if any"; "Empty text is no text. An
// empty name, title or description is not written, and reads as absent; so does a title of spaces
// only." spec/features/timeline.md, "Logs in the timeline".
describe("a log's own title", () => {
  const titledLog = { ...(contents.logs[0] as TripContents["logs"][number]), title: "捷運上" };
  const titled: TripContents = { ...contents, logs: [titledLog, contents.logs[1] as TripContents["logs"][number]] };
  const titledFile: TripFile = { contents: titled, unknown: new Map() };
  const written = () => JSON.parse(writeTripFile(titledFile)) as Json;
  const readLog = (result: ReturnType<typeof readTripFile>, i: number) => {
    if (!result.ok) throw new Error(result.detail);
    return result.file.contents.logs[i];
  };
  /** Writes the titled trip, lets `edit` change the JSON, and reads it back. */
  function roundTripTitled(edit: (json: Json) => void) {
    const json = written();
    edit(json);
    return readTripFile(JSON.stringify(json));
  }

  it("is written with the log and read back", () => {
    expect(first(written(), "logs").title).toBe("捷運上");
    expect(readTripFile(writeTripFile(titledFile))).toEqual({ ok: true, file: titledFile });
  });

  it("is not written for a log without one", () => {
    expect((written().logs as Json[])[1]).not.toHaveProperty("title");
  });

  it("reads a log an older app wrote, with no title, as having none", () => {
    const read = roundTrip();
    if (!read.ok) throw new Error(read.detail);
    for (const log of read.file.contents.logs) expect(log).not.toHaveProperty("title");
  });

  it.each([
    ["empty", ""],
    ["of spaces only", "  "],
  ])("is not written when %s", (_, title) => {
    const empty = { ...contents, logs: [{ ...contents.logs[0], title }] } as TripContents;
    expect(writeTripFile({ contents: empty, unknown: new Map() })).not.toContain('"title"');
  });

  it.each([
    ["an empty title", ""],
    ["a title of spaces only", "   "],
  ])("reads %s as none", (_, title) => {
    expect(readLog(roundTripTitled((j) => Object.assign(first(j, "logs"), { title })), 0)).not.toHaveProperty("title");
  });

  it("reads a title with words as written", () => {
    expect(readLog(roundTripTitled((j) => Object.assign(first(j, "logs"), { title: "On the Red line" })), 0)?.title).toBe("On the Red line");
  });

  // "Changing the format": fields the app does not know are kept. A title is one it knows, so a
  // title the user removed is gone when the trip is written back, not kept as an unknown field.
  it("is read as the log's own, so a title removed is not written back", () => {
    const read = roundTrip((j) => Object.assign(first(j, "logs"), { title: "捷運上" }));
    if (!read.ok) throw new Error(read.detail);
    const logs = read.file.contents.logs.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== "title")) as typeof l);
    const again = JSON.parse(writeTripFile({ ...read.file, contents: { ...read.file.contents, logs } })) as Json;
    expect(first(again, "logs")).not.toHaveProperty("title");
  });
});

// spec/trip-format.md, "trip.json": `groups`, "Each group of logs: identifier, name, and its stops as
// the user last set them (`logs`) ... Absent when the trip has none"; "A group is read from its
// stops": a listed log the trip no longer has is ignored and dropped at the next save; a group with
// fewer than two listed logs the trip still has, or with no name, is dropped at the next save;
// group identifiers are unique. What groups are is in src/domain/groups.test.ts.
describe("groups of logs", () => {
  const nara: Group = { id: "group-1" as GroupId, tripId, name: "Nara", logIds: ["log-1", "log-3"] as LogId[] };
  const groupedFile = (...groups: Group[]): TripFile => ({ contents: { ...contents, groups }, unknown: new Map() });
  const written = (f: TripFile) => JSON.parse(writeTripFile(f)) as Json;
  /** Writes `f`, lets `edit` change the JSON, reads it back and writes it again. */
  function rewritten(f: TripFile, edit: (json: Json) => void): Json {
    const json = written(f);
    edit(json);
    const read = readTripFile(JSON.stringify(json));
    if (!read.ok) throw new Error(read.detail);
    return written(read.file);
  }

  it("are written with their identifier, name and logs, and read back", () => {
    expect(written(groupedFile(nara)).groups).toEqual([{ id: "group-1", name: "Nara", logs: ["log-1", "log-3"] }]);
    expect(readTripFile(writeTripFile(groupedFile(nara)))).toEqual({ ok: true, file: groupedFile(nara) });
  });

  it("are not written for a trip without any", () => {
    expect(written(file)).not.toHaveProperty("groups");
    expect(written(groupedFile())).not.toHaveProperty("groups");
  });

  it("are read as none from a file written before them", () => {
    const read = roundTrip();
    expect(read.ok && (read.file.contents.groups ?? [])).toEqual([]);
  });

  it("keep what a newer app added to a group when written back", () => {
    const again = rewritten(groupedFile(nara), (j) => Object.assign(first(j, "groups"), { colour: "red" }));
    expect(first(again, "groups")).toEqual({ id: "group-1", name: "Nara", logs: ["log-1", "log-3"], colour: "red" });
  });

  it("refuse a group identifier used twice, naming the field", () => {
    const json = written(groupedFile(nara));
    (json.groups as Json[]).push({ ...first(json, "groups") });
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain("groups[1].id");
  });

  it("refuse a group identifier unsafe as an identifier, naming the field", () => {
    const json = written(groupedFile(nara));
    Object.assign(first(json, "groups"), { id: "../x" });
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain("groups[0].id");
  });

  it("ignore a listed log the trip no longer has, and drop it at the next save", () => {
    const again = rewritten(groupedFile(nara), (j) => Object.assign(first(j, "groups"), { logs: ["log-1", "gone", "log-3"] }));
    expect(first(again, "groups").logs).toEqual(["log-1", "log-3"]);
  });

  it("drop at the next save a group with fewer than two listed logs the trip still has", () => {
    const again = rewritten(groupedFile(nara), (j) => Object.assign(first(j, "groups"), { logs: ["log-1", "gone"] }));
    expect(again).not.toHaveProperty("groups");
  });

  it.each([
    ["no name", (g: Json) => delete g.name],
    ["an empty name", (g: Json) => Object.assign(g, { name: "" })],
    ["a name of spaces only", (g: Json) => Object.assign(g, { name: "  " })],
  ])("drop at the next save a group with %s", (_, edit) => {
    expect(rewritten(groupedFile(nara), (j) => edit(first(j, "groups")))).not.toHaveProperty("groups");
  });

  it("drop a group without a name, or with fewer than two of the trip's logs, when written", () => {
    const blank = { ...nara, id: "group-2" as GroupId, name: "  " };
    const lone = { ...nara, id: "group-3" as GroupId, logIds: ["log-1", "gone"] as LogId[] };
    expect((written(groupedFile(nara, blank, lone)).groups as Json[]).map((g) => g.id)).toEqual(["group-1"]);
  });

  it("leave everything else in the trip as it was", () => {
    const read = readTripFile(writeTripFile(groupedFile(nara)));
    if (!read.ok) throw new Error(read.detail);
    expect({ ...read.file.contents, groups: undefined }).toEqual({ ...contents, groups: undefined });
  });

  it("accept whatever they write, and write it again unchanged", () => {
    fc.assert(
      fc.property(
        tripContents.chain((generated) =>
          fc.record({
            generated: fc.constant(generated),
            groups: fc.uniqueArray(fc.record({ id: identifier, name: fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,9}$/), logs: fc.subarray(generated.logs.map((l) => l.id)) }), { selector: (g) => g.id, maxLength: 3 }),
          }),
        ),
        ({ generated, groups }) => {
          const withGroups = { ...generated, groups: groups.map((g) => ({ id: g.id as GroupId, tripId, name: g.name, logIds: g.logs })) };
          const text = writeTripFile({ contents: withGroups, unknown: new Map() });
          const read = readTripFile(text);
          if (!read.ok) throw new Error(read.detail);
          expect(writeTripFile(read.file)).toBe(text);
        },
      ),
    );
  });
});

describe("photo file names", () => {
  it("start with the local time and end with the start of the hash", () => {
    expect(photoBaseName(photo)).toBe("2026-10-22_13-21-19_3f9a1c2e04d7");
  });

  it("read a named zone's clock, daylight saving included", () => {
    const newYork: Zone = { kind: "iana", name: "America/New_York" };
    // 16:00 UTC is 12:00 in New York in July (UTC-4) and 11:00 in January (UTC-5).
    expect(photoBaseName({ ...photo, time: { ...at, instant: Date.UTC(2026, 6, 4, 16), zone: newYork } })).toMatch(/^2026-07-04_12-00-00_/);
    expect(photoBaseName({ ...photo, time: { ...at, instant: Date.UTC(2026, 0, 4, 16), zone: newYork } })).toMatch(/^2026-01-04_11-00-00_/);
  });

  it("say undated when the time came from the file", () => {
    expect(photoBaseName({ ...photo, timeSource: "file" })).toBe("undated_3f9a1c2e04d7");
  });

  it("are found by hash whatever the time part says", () => {
    expect(findPhotoFile(["2026-10-21_00-00-00_aaaaaaaaaaaa.jpg", "2025-01-01_00-00-00_3f9a1c2e04d7.jpg"], photo)).toBe(
      "2025-01-01_00-00-00_3f9a1c2e04d7.jpg",
    );
  });
});

// spec/trip-format.md, "Changing the format": "Version 2 ... changed what coordinates mean ... A
// version 1 file holds nothing approximate, so it upgrades with no other change. The app reads
// both and writes 2 on every save."
describe("schema versions", () => {
  it("reads a version 1 file as it was, and writes it back as version 2", () => {
    const read = roundTrip((j) => (j.schemaVersion = 1));
    expect(read).toEqual({ ok: true, file });
    if (!read.ok) return;
    expect((JSON.parse(writeTripFile(read.file)) as Json).schemaVersion).toBe(2);
  });

  it("reads a version 2 file", () => {
    expect(roundTrip((j) => (j.schemaVersion = 2))).toEqual({ ok: true, file });
  });
});

// spec/trip-format.md, "trip.json": `private: true` on logs and photos, `approximate: true` on
// places and on photos' present coordinates, `trip.importedFrom`; each written only when set.
describe("private marks, approximate points and where a trip was imported from", () => {
  const importedAt = Date.UTC(2026, 11, 30, 10, 0, 0);
  const marked: TripContents = {
    trip: { ...contents.trip, importedFrom: { sharedBy: "Mina", at: importedAt } },
    places: [{ ...(contents.places[0] as TripContents["places"][number]), lat: 34.685, lng: 135.845, approximate: true }],
    logs: [{ ...(contents.logs[0] as TripContents["logs"][number]), private: true }, contents.logs[1] as TripContents["logs"][number]],
    photos: [
      { ...photo, coords: { kind: "present", lat: 34.685, lng: 135.845, approximate: true }, private: true },
      contents.photos[1] as Photo,
    ],
  };
  const markedFile: TripFile = { contents: marked, unknown: new Map() };

  it("are written and read back", () => {
    const text = writeTripFile(markedFile);
    const json = JSON.parse(text) as Json;
    expect(first(json, "logs").private).toBe(true);
    expect(first(json, "photos").private).toBe(true);
    expect(first(json, "places").approximate).toBe(true);
    expect((first(json, "photos").coords as Json).approximate).toBe(true);
    expect((json.trip as Json).importedFrom).toEqual({ sharedBy: "Mina", at: "2026-12-30T10:00:00Z" });
    expect(readTripFile(text)).toEqual({ ok: true, file: markedFile });
  });

  it("reads where a trip was imported from without a name", () => {
    const unnamed: TripFile = { contents: { ...marked, trip: { ...marked.trip, importedFrom: { at: importedAt } } }, unknown: new Map() };
    const text = writeTripFile(unnamed);
    expect((JSON.parse(text) as Json).trip).toMatchObject({ importedFrom: { at: "2026-12-30T10:00:00Z" } });
    expect(readTripFile(text)).toEqual({ ok: true, file: unnamed });
  });

  it("are not written for a trip with nothing marked", () => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    expect(json.trip).not.toHaveProperty("importedFrom");
    for (const l of json.logs as Json[]) expect(l).not.toHaveProperty("private");
    for (const p of json.photos as Json[]) {
      expect(p).not.toHaveProperty("private");
      expect(p.coords).not.toHaveProperty("approximate");
    }
    for (const p of json.places as Json[]) expect(p).not.toHaveProperty("approximate");
  });

  it("accept whatever they write, and write it again unchanged", () => {
    fc.assert(
      fc.property(tripContents, fc.array(fc.boolean(), { minLength: 12, maxLength: 12 }), (generated, marks) => {
        const withMarks: TripContents = {
          ...generated,
          places: generated.places.map((p, i) => (marks[i] ? { ...p, approximate: true as const } : p)),
          logs: generated.logs.map((l, i) => (marks[4 + i] ? { ...l, private: true as const } : l)),
          photos: generated.photos.map((p, i) => ({
            ...p,
            ...(marks[8 + i] && { private: true as const }),
            ...(p.coords.kind === "present" && marks[11 - i] && { coords: { ...p.coords, approximate: true as const } }),
          })),
        };
        const text = writeTripFile({ contents: withMarks, unknown: new Map() });
        const read = readTripFile(text);
        if (!read.ok) throw new Error(read.detail);
        // Only the marks: the generated trips hold empty text, which is no text (spec/trip-format.md,
        // "trip.json"), so the whole contents do not read back as written.
        const marked = (c: TripContents) => ({
          places: c.places.map((p) => p.approximate),
          logs: c.logs.map((l) => l.private),
          photos: c.photos.map((p) => [p.private, p.coords.kind === "present" && p.coords.approximate]),
        });
        expect(marked(read.file.contents)).toEqual(marked(withMarks));
        expect(writeTripFile(read.file)).toBe(text);
      }),
    );
  });

  it.each<[string, (json: Json) => void, string]>([
    ["a log's private mark that is false", (j) => Object.assign(first(j, "logs"), { private: false }), "logs[0].private"],
    ["a log's private mark that is text", (j) => Object.assign(first(j, "logs"), { private: "yes" }), "logs[0].private"],
    ["a photo's private mark that is a number", (j) => Object.assign(first(j, "photos"), { private: 1 }), "photos[0].private"],
    ["a place's approximate mark that is text", (j) => Object.assign(first(j, "places"), { approximate: "1 km" }), "places[0].approximate"],
    ["a photo's approximate mark that is false", (j) => Object.assign(first(j, "photos").coords as Json, { approximate: false }), "photos[0].coords.approximate"],
    ["where it was imported from that is not an object", (j) => Object.assign(j.trip as Json, { importedFrom: "Mina" }), "trip.importedFrom"],
    ["where it was imported from with no time", (j) => Object.assign(j.trip as Json, { importedFrom: { sharedBy: "Mina" } }), "trip.importedFrom.at"],
    ["where it was imported from at a time that is not an instant", (j) => Object.assign(j.trip as Json, { importedFrom: { at: "yesterday" } }), "trip.importedFrom.at"],
    ["who shared it that is not text", (j) => Object.assign(j.trip as Json, { importedFrom: { sharedBy: 7, at: "2026-12-30T10:00:00Z" } }), "trip.importedFrom.sharedBy"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const result = roundTrip(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });
});

// spec/trip-format.md, "trip.json": `sharedBy` and `partial` are "only in a shared file", and
// "Where the folders live": they "are read on import ... and never written to the device, Drive or
// a later export".
describe("who shared a file, and whether it is partial", () => {
  it("are read apart from the trip, not kept with the fields written back as they were", () => {
    const read = roundTrip((j) => Object.assign(j, { sharedBy: "Mina", partial: true }));
    if (!read.ok) throw new Error(read.detail);
    expect(read.file.shared).toEqual({ sharedBy: "Mina", partial: true });
    expect(read.file.contents).toEqual(contents);
    const again = JSON.parse(writeTripFile({ contents: read.file.contents, unknown: read.file.unknown })) as Json;
    expect(again).not.toHaveProperty("sharedBy");
    expect(again).not.toHaveProperty("partial");
  });

  it("read a file that names no one, or is whole", () => {
    const named = roundTrip((j) => Object.assign(j, { sharedBy: "Mina" }));
    expect(named.ok && named.file.shared).toEqual({ sharedBy: "Mina", partial: false });
    const unnamed = roundTrip((j) => Object.assign(j, { partial: true }));
    expect(unnamed.ok && unnamed.file.shared).toEqual({ partial: true });
  });

  it("are absent from a file that was not shared", () => {
    const read = roundTrip();
    expect(read.ok && read.file).not.toHaveProperty("shared");
  });

  it("are written for a shared file, and only when set", () => {
    const shared = JSON.parse(writeTripFile({ ...file, shared: { sharedBy: "Mina", partial: true } })) as Json;
    expect(shared).toMatchObject({ sharedBy: "Mina", partial: true });
    const whole = JSON.parse(writeTripFile({ ...file, shared: { partial: false } })) as Json;
    expect(whole).not.toHaveProperty("sharedBy");
    // Its presence is what tells a shared file from a full archive (spec/trip-format.md, "trip.json").
    expect(whole).toHaveProperty("partial", false);
  });

  it.each<[string, unknown, unknown]>([
    ["a name that is not text", 7, undefined],
    ["an empty name", "", undefined],
    ["a name over 100 characters", "M".repeat(101), undefined],
    ["partial that is text", undefined, "yes"],
  ])("refuses %s, naming the field", (_, sharedBy, partial) => {
    const result = roundTrip((j) => Object.assign(j, sharedBy === undefined ? {} : { sharedBy }, partial === undefined ? {} : { partial }));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(sharedBy === undefined ? "partial" : "sharedBy");
  });

  it("reads a name of exactly 100 characters", () => {
    const name = "M".repeat(100);
    const read = roundTrip((j) => Object.assign(j, { sharedBy: name }));
    expect(read.ok && read.file.shared?.sharedBy).toBe(name);
  });
});

// ---- generated trips, for the property above ----

const identifier = fc.stringMatching(/^[A-Za-z0-9_-]{1,12}$/);
const zone: fc.Arbitrary<Zone> = fc.oneof(
  fc.constantFrom<Zone>({ kind: "iana", name: "Asia/Tokyo" }, { kind: "iana", name: "Pacific/Honolulu" }),
  fc.integer({ min: -12 * 60, max: 14 * 60 }).map((minutes): Zone => ({ kind: "offset", minutes })),
);
const time = fc.record({
  instant: fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) }),
  zone,
  zoneSource: fc.constantFrom("metadata" as const, "coordinates" as const, "trip" as const, "user" as const),
});
const lat = fc.double({ min: -90, max: 90, noNaN: true });
const lng = fc.double({ min: -180, max: 180, noNaN: true });

const tripContents: fc.Arbitrary<TripContents> = fc
  .record({
    name: fc.string(),
    homeZone: zone,
    unplacedGapMinutes: fc.option(fc.nat({ max: 600 }), { nil: undefined }),
    places: fc.uniqueArray(fc.record({ id: identifier, lat, lng, name: fc.option(fc.string(), { nil: undefined }), source: fc.constantFrom("search" as const, "manual" as const, "inferred" as const) }), { selector: (p) => p.id, maxLength: 4 }),
    logs: fc.uniqueArray(
      fc.record({
        id: identifier,
        time,
        createdAt: time.map((t) => t.instant),
        description: fc.option(fc.string(), { nil: undefined }),
        title: fc.option(fc.string(), { nil: undefined }),
        placeIndex: fc.nat(),
        toFind: fc.option(fc.record({ name: fc.stringMatching(/^[A-Za-z](?:[A-Za-z ]{0,9}[A-Za-z])?$/), area: fc.option(fc.stringMatching(/^[A-Za-z](?:[A-Za-z ]{0,9}[A-Za-z])?$/), { nil: undefined }) }), { nil: undefined }),
        todo: fc.option(fc.subarray(["no-place" as const, "time-from-file" as const], { minLength: 1 }), { nil: undefined }),
        timeSetByUser: fc.boolean(),
        placeSetByUser: fc.boolean(),
        photosSetByUser: fc.boolean(),
      }),
      { selector: (l) => l.id, maxLength: 4 },
    ),
    photos: fc.uniqueArray(
      fc.record({
        id: identifier,
        contentHash: fc.stringMatching(/^[0-9a-f]{64}$/),
        time,
        timeSource: fc.constantFrom("metadata" as const, "file" as const),
        coords: fc.oneof(fc.record({ kind: fc.constant("present" as const), lat, lng }), fc.constant({ kind: "absent" as const }), fc.constant({ kind: "stripped" as const })),
        estimated: fc.option(fc.constantFrom("neighbours" as const, "history" as const, "set-time" as const), { nil: undefined }),
        logIndex: fc.nat(),
      }),
      { selector: (p) => p.contentHash, maxLength: 4 },
    ),
  })
  .map(({ name, homeZone, unplacedGapMinutes, places, logs, photos }) => ({
    trip: { id: tripId, name, homeZone, ...(unplacedGapMinutes !== undefined && { unplacedGapMinutes }) },
    places: places.map(({ name: placeName, ...p }) => ({ ...p, id: p.id as PlaceId, tripId, ...(placeName !== undefined && { name: placeName }) })),
    logs: logs.map(({ placeIndex, description, title, toFind, todo, timeSetByUser, placeSetByUser, photosSetByUser, ...l }) => {
      const place = places.length > 0 ? places[placeIndex % places.length] : undefined;
      return {
        ...l,
        id: l.id as LogId,
        tripId,
        ...(place && { placeId: place.id as PlaceId }),
        // A log has a place or a place to find, never both (spec/concepts.md, "Invariants").
        ...(!place && toFind && { toFind: { name: toFind.name, ...(toFind.area !== undefined && { area: toFind.area }) } }),
        ...(description !== undefined && { description }),
        ...(title !== undefined && { title }),
        ...(todo !== undefined && { todo }),
        ...(timeSetByUser && { timeSetByUser: true as const }),
        ...(placeSetByUser && place && { placeSetByUser: true as const }),
        ...(photosSetByUser && { photosSetByUser: true as const }),
      };
    }),
    // Photo ids must be unique too; a photo needs a log.
    photos:
      logs.length === 0
        ? []
        : [...new Map(photos.map((p) => [p.id, p])).values()].map(({ logIndex, estimated, ...p }) => ({
            ...p,
            id: p.id as PhotoId,
            tripId,
            logId: (logs[logIndex % logs.length]?.id ?? "") as LogId,
            ...(estimated !== undefined && { estimated }),
          })),
  }));
