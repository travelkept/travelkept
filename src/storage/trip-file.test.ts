import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importPhotos, type LogId, type Photo, type PhotoId, type PlaceId, type TripContents, type TripId, type Zone } from "../domain";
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
    { id: "log-2" as LogId, tripId, time: at, createdAt: Date.UTC(2026, 10, 1), placeId: "place-1" as PlaceId, estimated: "neighbours" },
    { id: "log-3" as LogId, tripId, time: at, createdAt: Date.UTC(2026, 10, 1), todo: ["no-place", "time-from-file"] },
  ],
  photos: [photo],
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
    expect(text).toContain('\n  "schemaVersion": 1,\n');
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

  it("writes how a log's place was estimated and why it is on the to-do list", () => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    const logs = json.logs as Json[];
    expect(logs[0]).not.toHaveProperty("estimated");
    expect(logs[0]).not.toHaveProperty("todo");
    expect(logs[1]?.estimated).toBe("neighbours");
    expect(logs[2]?.todo).toEqual(["no-place", "time-from-file"]);
  });

  // spec/trip-format.md, "Changing the format": a field whose values can grow.
  it("reads an estimate or to-do reason a newer app wrote as a generic one, and writes it back as it was", () => {
    const read = roundTrip((j) => {
      Object.assign(first(j, "logs"), { estimated: "from-history", todo: ["no-place", "choose-place"] });
    });
    if (!read.ok) throw new Error(read.detail);
    expect(read.file.contents.logs[0]).toMatchObject({ estimated: "other", todo: ["no-place", "other"] });
    const again = first(JSON.parse(writeTripFile(read.file)) as Json, "logs");
    expect(again.estimated).toBe("from-history");
    expect(again.todo).toEqual(["no-place", "choose-place"]);
  });

  it("writes a to-do list the app changed as changed, not the newer app's value it replaced", () => {
    const read = roundTrip((j) => {
      Object.assign(first(j, "logs"), { todo: ["choose-place"] });
    });
    if (!read.ok) throw new Error(read.detail);
    const edited = { ...read.file, contents: { ...read.file.contents, logs: read.file.contents.logs.map((l, i) => (i === 0 ? { ...l, todo: ["no-place" as const] } : l)) } };
    expect(first(JSON.parse(writeTripFile(edited)) as Json, "logs").todo).toEqual(["no-place"]);
  });

  // spec/trip-format.md, "Changing the format", across an import: a later import estimates a log
  // a newer app also put on the list for a reason this app does not know. "no-place" is dealt
  // with; the newer app's reason must be written back as it was, not as the generic "other".
  it("keeps a newer app's to-do reason when an import estimates the log and the trip is saved", () => {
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
    Object.assign(first(json, "logs"), { todo: ["no-place", "choose-place"] });
    const read = readTripFile(JSON.stringify(json));
    if (!read.ok) throw new Error(read.detail);

    // The neighbour before it, at the same place 40 minutes before the one after.
    const result = importPhotos(
      read.file.contents,
      [{ contentHash: "a".repeat(64), capturedAt: { year: 2026, month: 10, day: 1, hour: 10, minute: 0, second: 0 }, offset: plus9, coords: { kind: "present", lat: 34.685, lng: 135.843 }, modifiedAt: 0 }],
      Date.UTC(2026, 10, 2),
    );
    expect(result.updatedLogs.map((l) => l.id)).toEqual(["waiting"]);
    const c = read.file.contents;
    const after: TripContents = {
      ...c,
      places: [...c.places, ...result.places],
      logs: [...c.logs.map((l) => result.updatedLogs.find((u) => u.id === l.id) ?? l), ...result.logs],
      photos: [...c.photos, ...result.photos],
    };

    const written = (JSON.parse(writeTripFile({ contents: after, unknown: read.file.unknown })) as { logs: Json[] }).logs.find((l) => l.id === "waiting");
    expect(written?.estimated).toBe("neighbours");
    expect(written?.todo).toEqual(["choose-place"]);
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

  it("refuses a newer schema version without reading it", () => {
    expect(roundTrip((j) => (j.schemaVersion = 2))).toMatchObject({ ok: false, reason: "newer-version" });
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
    ["an estimate that is not text", (j) => Object.assign(first(j, "logs"), { estimated: 3 }), "logs[0].estimated"],
    ["to-do reasons that are not a list", (j) => Object.assign(first(j, "logs"), { todo: "no-place" }), "logs[0].todo"],
    ["a to-do reason that is not text", (j) => Object.assign(first(j, "logs"), { todo: [7] }), "logs[0].todo"],
    ["a photo of a missing log", (j) => Object.assign(first(j, "photos"), { logId: "nowhere" }), "photos[0].logId"],
    ["an unknown coordinates kind", (j) => Object.assign(first(j, "photos"), { coords: { kind: "guessed" } }), "photos[0].coords.kind"],
    ["a hash that is not SHA-256 hex", (j) => Object.assign(first(j, "photos"), { contentHash: "ABC" }), "photos[0].contentHash"],
    ["two photos with one content", (j) => (j.photos as Json[]).push({ ...first(j, "photos"), id: "photo-2" }), "photos[1].contentHash"],
    ["an identifier unsafe as a folder name", (j) => Object.assign(j.trip as Json, { id: "../x" }), "trip.id"],
    ["an identifier over 100 characters", (j) => Object.assign(first(j, "places"), { id: "p".repeat(101) }), "places[0].id"],
    ["an identifier used twice", (j) => (j.places as Json[]).push({ ...first(j, "places") }), "places[1].id"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const result = field === "not JSON" ? readTripFile("{") : roundTrip(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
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
    places: fc.uniqueArray(fc.record({ id: identifier, lat, lng, name: fc.option(fc.string(), { nil: undefined }), source: fc.constantFrom("search" as const, "manual" as const, "inferred" as const) }), { selector: (p) => p.id, maxLength: 4 }),
    logs: fc.uniqueArray(
      fc.record({
        id: identifier,
        time,
        createdAt: time.map((t) => t.instant),
        description: fc.option(fc.string(), { nil: undefined }),
        placeIndex: fc.nat(),
        estimated: fc.option(fc.constant("neighbours" as const), { nil: undefined }),
        todo: fc.option(fc.subarray(["no-place" as const, "time-from-file" as const], { minLength: 1 }), { nil: undefined }),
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
        logIndex: fc.nat(),
      }),
      { selector: (p) => p.contentHash, maxLength: 4 },
    ),
  })
  .map(({ name, homeZone, places, logs, photos }) => ({
    trip: { id: tripId, name, homeZone },
    places: places.map(({ name: placeName, ...p }) => ({ ...p, id: p.id as PlaceId, tripId, ...(placeName !== undefined && { name: placeName }) })),
    logs: logs.map(({ placeIndex, description, estimated, todo, ...l }) => {
      const place = places.length > 0 ? places[placeIndex % places.length] : undefined;
      return {
        ...l,
        id: l.id as LogId,
        tripId,
        ...(place && { placeId: place.id as PlaceId }),
        ...(description !== undefined && { description }),
        ...(estimated !== undefined && { estimated }),
        ...(todo !== undefined && { todo }),
      };
    }),
    // Photo ids must be unique too; a photo needs a log.
    photos:
      logs.length === 0
        ? []
        : [...new Map(photos.map((p) => [p.id, p])).values()].map(({ logIndex, ...p }) => ({ ...p, id: p.id as PhotoId, tripId, logId: (logs[logIndex % logs.length]?.id ?? "") as LogId })),
  }));
