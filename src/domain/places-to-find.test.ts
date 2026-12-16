import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addLogToFind, applyFoundPoints, findListText, instantFromWallClock, placesToFind, readFoundPoints,
  type FoundReading, type LocalTime, type Log, type LogId, type Photo, type PhotoId, type Place, type PlaceId, type PlaceToFind, type TripContents,
  type TripId, type Zone,
} from "./index";

// Places without a point: spec/features/map.md, "Places without a point" ("Adding a place without
// a point", "Finding points with an assistant"); spec/concepts.md, "Log" and "Invariants" (a log
// has a place or a place to find, never both); spec/features/photo-import.md, "Dealing with the
// to-do list", "Places to find". What a user sees of them is in
// tests/e2e/both-places-to-find.spec.ts; here are the rules with many cases.
//
// Signatures, exported from src/domain/index.ts (src/domain/places-to-find.ts, model.ts):
//
//   interface PlaceToFind { name: string; area?: string }          // Log.toFind?: PlaceToFind
//   interface ToFindRow { id: LogId /* its first log's */; name: string; area?: string; logs: Log[] /* time order */ }
//   type FoundPoint = { row: LogId; lat: number; lng: number; name?: string; source?: string; sure?: boolean }
//   type FoundReading = { kind: "none" } | { kind: "read"; points: FoundPoint[]; notFound: number; unmatched: number }
//
//   function addLogToFind(contents, add: { toFind: PlaceToFind; time: LocalTime }, logId: LogId, now: number): { contents: TripContents; log: Log }
//   function placesToFind(contents: TripContents): ToFindRow[]
//   function findListText(rows: readonly ToFindRow[]): string
//   function readFoundPoints(text: string, rows: readonly ToFindRow[]): FoundReading
//   function applyFoundPoints(contents, accepted: { row: LogId; lat: number; lng: number; zone?: Zone }[], newPlaceId: (i: number) => PlaceId): TripContents

const tripId = "trip-1" as TripId;
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const plus9: Zone = { kind: "offset", minutes: 540 };
const NOW = 7_000;

const wall = (day: number, hour: number, minute = 0) => ({ year: 2026, month: 10, day, hour, minute, second: 0 });
/** A time typed on the add step: read in the trip's home zone, Taipei. */
const typed = (day: number, hour: number, minute = 0): LocalTime => ({ instant: instantFromWallClock(wall(day, hour, minute), taipei), zone: taipei, zoneSource: "trip" });
/** A photo's time, at +09:00. */
const shotAt = (day: number, hour: number, minute = 0): LocalTime => ({ instant: instantFromWallClock(wall(day, hour, minute), plus9), zone: plus9, zoneSource: "metadata" });

function log(id: string, time: LocalTime, fields: Partial<Log> = {}): Log {
  return { id: id as LogId, tripId, time, createdAt: 0, ...fields };
}
const toFind = (name: string, area?: string): PlaceToFind => (area === undefined ? { name } : { name, area });
function photo(id: string, logId: string, time: LocalTime): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: `hash-${id}`, time, timeSource: "metadata", coords: { kind: "absent" } };
}

// Arashiyama Station, and a temple about 400 m away.
const station: Place = { id: "station" as PlaceId, tripId, lat: 35.0172, lng: 135.6777, name: "Arashiyama Station", source: "search" };
const temple: Place = { id: "temple" as PlaceId, tripId, lat: 35.0158, lng: 135.6737, name: "Tenryu-ji", source: "manual" };

/**
 * A trip in Kyoto, its home zone Taipei:
 * - station, at the station, 20 Oct 10:00 (+09:00);
 * - kissa, "Kissa Master" in Arashiyama, 20 Oct 12:00 typed in Taipei;
 * - stall, "Tofu stall" with no area, 21 Oct 10:00 typed in Taipei;
 * - kissa-again, " kissa master" in "ARASHIYAMA ", 21 Oct 15:00 (+09:00), holding a photo;
 * - shop, "Bamboo shop" in Sagano, 22 Oct 11:00 typed in Taipei;
 * - note, no place and nothing to find, 22 Oct 12:00.
 */
const trip: TripContents = {
  trip: { id: tripId, name: "Kyoto finds", homeZone: taipei },
  places: [station, temple],
  logs: [
    log("station", shotAt(20, 10), { placeId: station.id }),
    log("kissa", typed(20, 12), { toFind: toFind("Kissa Master", "Arashiyama") }),
    log("stall", typed(21, 10), { toFind: toFind("Tofu stall") }),
    log("kissa-again", shotAt(21, 15), { toFind: toFind(" kissa master", "ARASHIYAMA ") }),
    log("shop", typed(22, 11), { toFind: toFind("Bamboo shop", "Sagano") }),
    log("note", typed(22, 12)),
  ],
  photos: [photo("p1", "kissa-again", shotAt(21, 15)), photo("p2", "station", shotAt(20, 10))],
};
const rows = placesToFind(trip);

const logIn = (c: TripContents, id: string): Log => {
  const found = c.logs.find((l) => l.id === id);
  if (!found) throw new Error(`no log ${id}`);
  return found;
};
const read = (reading: FoundReading) => {
  if (reading.kind !== "read") throw new Error("expected points to be read");
  return reading;
};
const fenced = (json: unknown) => "Here is what I found:\n\n```json\n" + JSON.stringify(json, null, 2) + "\n```\n\nLet me know if you need more.";
const answer = (fields: Record<string, unknown>) => ({ found: true, source: "https://example.com/page", sure: true, ...fields });

// ---- Adding a place without a point

describe("addLogToFind", () => {
  it("adds a hand-written log with the place to find, the time given, and no place, mark or photos", () => {
    const time = typed(21, 12);
    const { contents, log: added } = addLogToFind(trip, { toFind: toFind("Ramen Kagetsu", "Arashiyama"), time }, "new-log" as LogId, NOW);
    expect(added).toEqual({ id: "new-log", tripId, time, createdAt: NOW, toFind: { name: "Ramen Kagetsu", area: "Arashiyama" } });
    expect(contents.logs).toContainEqual(added);
    expect(contents.logs).toHaveLength(trip.logs.length + 1);
    expect(contents.places).toEqual(trip.places);
    expect(contents.photos).toEqual(trip.photos);
  });

  it("leaves the area out when there is none", () => {
    const { log: added } = addLogToFind(trip, { toFind: toFind("Ramen Kagetsu"), time: typed(21, 12) }, "new-log" as LogId, NOW);
    expect(added.toFind).toEqual({ name: "Ramen Kagetsu" });
    expect(added).not.toHaveProperty("placeId");
    expect(added).not.toHaveProperty("todo");
  });

  it("puts the log on the list of places to find, as its own row", () => {
    const { contents } = addLogToFind(trip, { toFind: toFind("Ramen Kagetsu"), time: typed(21, 12) }, "new-log" as LogId, NOW);
    expect(placesToFind(contents).map((r) => r.name)).toEqual(["Kissa Master", "Tofu stall", "Ramen Kagetsu", "Bamboo shop"]);
  });
});

// ---- The to-do list's group

describe("placesToFind", () => {
  it("makes one row per name and area, ignoring case and spaces at their ends, in the order of their first logs", () => {
    expect(rows.map((r) => [r.id, r.name, r.area])).toEqual([
      ["kissa", "Kissa Master", "Arashiyama"],
      ["stall", "Tofu stall", undefined],
      ["shop", "Bamboo shop", "Sagano"],
    ]);
  });

  it("holds every log of a row in time order, the row named for its first", () => {
    expect(rows[0]?.logs.map((l) => l.id)).toEqual(["kissa", "kissa-again"]);
  });

  it("leaves out logs with a place and logs with neither a place nor a place to find", () => {
    const ids = rows.flatMap((r) => r.logs.map((l) => l.id));
    expect(ids).not.toContain("station");
    expect(ids).not.toContain("note");
  });

  it("keeps one name in two areas as two rows", () => {
    const two = { ...trip, logs: [...trip.logs, log("kissa-kyoto", typed(22, 9), { toFind: toFind("Kissa Master", "Gion") })] };
    expect(placesToFind(two).filter((r) => r.name === "Kissa Master").map((r) => r.area)).toEqual(["Arashiyama", "Gion"]);
  });

  it("keeps a name with an area apart from the same name with none", () => {
    const two = { ...trip, logs: [...trip.logs, log("stall-2", typed(22, 9), { toFind: toFind("Tofu stall", "Saga") })] };
    expect(placesToFind(two).filter((r) => r.name === "Tofu stall")).toHaveLength(2);
  });

  it("starts a row from whichever log comes first in time, whatever order the trip lists them in", () => {
    const reversed = { ...trip, logs: [...trip.logs].reverse() };
    expect(placesToFind(reversed).map((r) => r.id)).toEqual(["kissa", "stall", "shop"]);
  });

  it("is empty for a trip with nothing to find", () => {
    expect(placesToFind({ ...trip, logs: trip.logs.filter((l) => !l.toFind) })).toEqual([]);
  });
});

// ---- The text that leaves the app

describe("findListText", () => {
  const text = findListText(rows);

  it("has one line per row, 'id | name | area | date', the date the first log's own local date", () => {
    expect(text).toMatch(/^kissa \| Kissa Master \| Arashiyama \| 2026-10-20$/m);
    expect(text).toMatch(/^shop \| Bamboo shop \| Sagano \| 2026-10-22$/m);
  });

  it("leaves an absent area empty", () => {
    expect(text).toMatch(/^stall \| Tofu stall \|\s*\| 2026-10-21$/m);
  });

  it("lists the rows in order, and not the later logs of a row", () => {
    const lines = text.split("\n").filter((l) => / \| \d{4}-\d{2}-\d{2}$/.test(l));
    expect(lines.map((l) => l.split(" | ")[0])).toEqual(["kissa", "stall", "shop"]);
    expect(text).not.toContain("kissa-again");
  });

  it("asks for a JSON array with id, name, lat, lng, found, source and sure", () => {
    expect(text).toMatch(/JSON/);
    for (const field of ["id", "name", "lat", "lng", "found", "source", "sure"]) expect(text).toContain(`"${field}"`);
  });

  // "sees exactly this and nothing else from the trip: no photos, no coordinates, not the trip's name."
  it("holds nothing else from the trip: not its name, nor any coordinates", () => {
    expect(text).not.toContain("Kyoto finds");
    expect(text).not.toContain("Arashiyama Station");
    expect(text).not.toContain(String(station.lat));
    expect(text).not.toContain("hash-p1");
  });

  it("reads the date in the log's own zone, not in UTC", () => {
    // 1:30 on 21 October in Taipei is still 20 October in UTC.
    const early = { ...trip, logs: [log("early", typed(21, 1, 30), { toFind: toFind("Night bus") })] };
    expect(findListText(placesToFind(early))).toMatch(/^early \| Night bus \|\s*\| 2026-10-21$/m);
  });
});

// ---- Reading an answer

describe("readFoundPoints, an assistant's answer", () => {
  it("reads a plain array, matching each answer to its row by id", () => {
    const reading = read(readFoundPoints(JSON.stringify([answer({ id: "kissa", name: "喫茶マスター", lat: 35.015, lng: 135.678 })]), rows));
    expect(reading.points).toEqual([{ row: "kissa", lat: 35.015, lng: 135.678, name: "喫茶マスター", source: "https://example.com/page", sure: true }]);
    expect(reading).toMatchObject({ notFound: 0, unmatched: 0 });
  });

  it("reads an array wrapped in prose and a code fence", () => {
    const reading = read(readFoundPoints(fenced([answer({ id: "kissa", name: "喫茶マスター", lat: 35.015, lng: 135.678 })]), rows));
    expect(reading.points.map((p) => p.row)).toEqual(["kissa"]);
  });

  it("reads an array wrapped in prose without a fence", () => {
    const text = `Sure! ${JSON.stringify([answer({ id: "stall", name: "Tofu Saga", lat: 35.02, lng: 135.67 })])} Hope that helps.`;
    expect(read(readFoundPoints(text, rows)).points.map((p) => p.row)).toEqual(["stall"]);
  });

  it("counts 'found' false, 'lat' null and a point not on Earth as not found", () => {
    const reading = read(readFoundPoints(fenced([
      answer({ id: "kissa", name: null, lat: null, lng: null, found: false, source: null }),
      answer({ id: "stall", name: "Tofu stall", lat: null, lng: 135.67 }),
      answer({ id: "shop", name: "Bamboo shop", lat: 95, lng: 135.67 }),
    ]), rows));
    expect(reading).toEqual({ kind: "read", points: [], notFound: 3, unmatched: 0 });
  });

  it("counts a point found with 'found' false as not found, whatever its coordinates", () => {
    const reading = read(readFoundPoints(JSON.stringify([answer({ id: "kissa", name: "Kissa", lat: 35, lng: 135, found: false })]), rows));
    expect(reading).toMatchObject({ points: [], notFound: 1 });
  });

  it("counts a longitude beyond 180 as not on Earth", () => {
    const reading = read(readFoundPoints(JSON.stringify([answer({ id: "kissa", name: "Kissa", lat: 35, lng: 200 })]), rows));
    expect(reading).toMatchObject({ points: [], notFound: 1 });
  });

  it("counts an answer whose id and name match no row as matching nothing", () => {
    const reading = read(readFoundPoints(JSON.stringify([
      answer({ id: "kissa", name: "喫茶マスター", lat: 35.015, lng: 135.678 }),
      answer({ id: "nowhere", name: "Somewhere", lat: 35, lng: 135.7 }),
    ]), rows));
    expect(reading.points).toHaveLength(1);
    expect(reading.unmatched).toBe(1);
  });

  it("falls back to the name when the id matches no row", () => {
    const reading = read(readFoundPoints(JSON.stringify([answer({ id: "old-id", name: "Tofu stall", lat: 35.02, lng: 135.67 })]), rows));
    expect(reading.points.map((p) => p.row)).toEqual(["stall"]);
    expect(reading.unmatched).toBe(0);
  });

  it("matches by name only when exactly one row has that name", () => {
    const twoStalls = placesToFind({ ...trip, logs: [...trip.logs, log("stall-2", typed(22, 9), { toFind: toFind("Tofu stall", "Saga") })] });
    const reading = read(readFoundPoints(JSON.stringify([answer({ id: "old-id", name: "Tofu stall", lat: 35.02, lng: 135.67 })]), twoStalls));
    expect(reading.points).toEqual([]);
    expect(reading.unmatched).toBe(1);
  });

  it("matches by id before name, even when the name is another row's", () => {
    const reading = read(readFoundPoints(JSON.stringify([answer({ id: "shop", name: "Tofu stall", lat: 35.02, lng: 135.67 })]), rows));
    expect(reading.points.map((p) => p.row)).toEqual(["shop"]);
  });

  it("counts only the first of two answers for one row", () => {
    const reading = read(readFoundPoints(JSON.stringify([
      answer({ id: "kissa", name: "First", lat: 35.015, lng: 135.678 }),
      answer({ id: "kissa", name: "Second", lat: 35.5, lng: 135.5 }),
    ]), rows));
    expect(reading.points).toEqual([expect.objectContaining({ row: "kissa", lat: 35.015, lng: 135.678, name: "First" })]);
  });

  it("counts a missing 'sure' as sure, and keeps 'sure' false as unsure", () => {
    const noSure = { id: "kissa", name: "Kissa", lat: 35.015, lng: 135.678, found: true, source: "https://example.com/page" };
    const reading = read(readFoundPoints(JSON.stringify([noSure, answer({ id: "shop", name: "Bamboo", lat: 35.02, lng: 135.67, sure: false })]), rows));
    expect(reading.points.map((p) => [p.row, p.sure])).toEqual([["kissa", true], ["shop", false]]);
  });

  it("carries the answer's own name and source, and none when the answer gives none", () => {
    const reading = read(readFoundPoints(JSON.stringify([
      { id: "kissa", lat: 35.015, lng: 135.678, found: true },
      answer({ id: "shop", name: "Bamboo Craft", lat: 35.02, lng: 135.67, source: "https://example.com/shop" }),
    ]), rows));
    const [kissa, shop] = reading.points;
    // "no name given" when the answer has none, never the row's own name.
    expect(kissa?.name).toBeUndefined();
    expect(kissa?.source).toBeUndefined();
    expect(shop).toMatchObject({ name: "Bamboo Craft", source: "https://example.com/shop" });
  });

  it.each([
    ["text with no array", "Sorry, I could not search the web just now."],
    ["an empty array", "[]"],
    ["an array of nothing the app reads", JSON.stringify([1, "two", null, { what: "else" }])],
    ["text that is not JSON at all", "[[[ not json"],
    ["a single object rather than an array", JSON.stringify(answer({ id: "kissa", name: "K", lat: 35, lng: 135 }))],
  ])("says no list of points was found for %s", (_, text) => {
    expect(readFoundPoints(text, rows)).toEqual({ kind: "none" });
  });

  it("reads the list text it made itself as no list of points", () => {
    // Pasting the question back by mistake must not read as an answer.
    const reading = readFoundPoints(findListText(rows), rows);
    expect(reading.kind === "none" || reading.points.length === 0).toBe(true);
  });
});

describe("readFoundPoints, Google Takeout's saved places", () => {
  const feature = (lng: number, lat: number, properties: Record<string, unknown>) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties });
  const collection = (...features: unknown[]) => JSON.stringify({ type: "FeatureCollection", features });

  it("reads the older format's Title, longitude first, from Google Maps saved places with no sure or unsure", () => {
    const reading = read(readFoundPoints(collection(feature(135.6712, 35.0189, { Title: "Tofu stall", "Google Maps URL": "http://maps.google.com/?cid=1" })), rows));
    expect(reading.points).toEqual([{ row: "stall", lat: 35.0189, lng: 135.6712, name: "Tofu stall", source: "Google Maps saved places" }]);
    expect(reading.points[0]?.sure).toBeUndefined();
  });

  it("reads the newer format's location name", () => {
    const reading = read(readFoundPoints(collection(feature(135.6721, 35.0201, { google_maps_url: "https://maps.google.com/?cid=2", location: { name: "Bamboo shop", address: "Sagano, Kyoto" } })), rows));
    expect(reading.points).toEqual([{ row: "shop", lat: 35.0201, lng: 135.6721, name: "Bamboo shop", source: "Google Maps saved places" }]);
  });

  it("matches a title ignoring case and spaces at its ends", () => {
    const reading = read(readFoundPoints(collection(feature(135.6712, 35.0189, { Title: "  TOFU STALL " })), rows));
    expect(reading.points.map((p) => p.row)).toEqual(["stall"]);
  });

  it("matches every row with that name, whatever their areas", () => {
    const twoStalls = placesToFind({ ...trip, logs: [...trip.logs, log("stall-2", typed(22, 9), { toFind: toFind("Tofu stall", "Saga") })] });
    const reading = read(readFoundPoints(collection(feature(135.6712, 35.0189, { Title: "Tofu stall" })), twoStalls));
    expect(reading.points.map((p) => p.row).sort()).toEqual(["stall", "stall-2"]);
  });

  it("counts only the first feature of a title", () => {
    const reading = read(readFoundPoints(collection(feature(135.6712, 35.0189, { Title: "Tofu stall" }), feature(135.9, 35.5, { Title: "Tofu stall" })), rows));
    expect(reading.points).toEqual([expect.objectContaining({ row: "stall", lat: 35.0189, lng: 135.6712 })]);
  });

  it("reads a point at 0, 0 as no point", () => {
    const reading = readFoundPoints(collection(feature(0, 0, { location: { name: "Kissa Master" } })), rows);
    expect(reading.kind === "none" || reading.points.length === 0).toBe(true);
  });

  it("counts a saved place that matches no row as matching nothing", () => {
    const reading = read(readFoundPoints(collection(feature(135.6712, 35.0189, { Title: "Tofu stall" }), feature(139.7, 35.6, { Title: "Somewhere else" })), rows));
    expect(reading.points).toHaveLength(1);
    expect(reading.unmatched).toBe(1);
  });
});

describe("readFoundPoints properties", () => {
  const row = fc.constantFrom(...rows.map((r) => r.id), "nowhere");
  const anyAnswer = fc.record({
    id: row,
    name: fc.option(fc.constantFrom("Kissa Master", "Tofu stall", "Bamboo shop", "Elsewhere"), { nil: null }),
    lat: fc.option(fc.double({ min: -120, max: 120, noNaN: true }), { nil: null }),
    lng: fc.option(fc.double({ min: -220, max: 220, noNaN: true }), { nil: null }),
    found: fc.boolean(),
    source: fc.option(fc.webUrl(), { nil: null }),
    sure: fc.option(fc.boolean(), { nil: undefined }),
  });

  it("never fails on any text", () => {
    fc.assert(fc.property(fc.string(), (text) => {
      const reading = readFoundPoints(text, rows);
      expect(["none", "read"]).toContain(reading.kind);
    }));
  });

  it("gives at most one point per row, each a row still to find and a point on Earth, and accounts for every answer at most once", () => {
    fc.assert(fc.property(fc.array(anyAnswer, { maxLength: 8 }), fc.boolean(), (answers, wrap) => {
      const reading = readFoundPoints(wrap ? fenced(answers) : JSON.stringify(answers), rows);
      if (reading.kind === "none") return;
      const ids = reading.points.map((p) => p.row);
      expect(new Set(ids).size).toBe(ids.length);
      for (const p of reading.points) {
        expect(rows.map((r) => r.id)).toContain(p.row);
        expect(Math.abs(p.lat)).toBeLessThanOrEqual(90);
        expect(Math.abs(p.lng)).toBeLessThanOrEqual(180);
      }
      expect(reading.points.length + reading.notFound + reading.unmatched).toBeLessThanOrEqual(answers.length);
    }));
  });

  it("reads the same points wrapped in prose and a fence as bare", () => {
    fc.assert(fc.property(fc.array(anyAnswer, { maxLength: 8 }), (answers) => {
      expect(readFoundPoints(fenced(answers), rows)).toEqual(readFoundPoints(JSON.stringify(answers), rows));
    }));
  });
});

// ---- Applying the accepted points

describe("applyFoundPoints", () => {
  const newIds = (i: number) => `found-${String(i)}` as PlaceId;
  const kissaAt = { row: "kissa" as LogId, lat: 35.015, lng: 135.678, zone: tokyo };

  it("makes each accepted row a new hand-placed place with the row's name, and no area", () => {
    const after = applyFoundPoints(trip, [kissaAt], newIds);
    expect(after.places).toEqual([...trip.places, { id: "found-0", tripId, lat: 35.015, lng: 135.678, name: "Kissa Master", source: "manual" }]);
  });

  it("moves every log of the row there, the user's place, its place to find dropped", () => {
    const after = applyFoundPoints(trip, [kissaAt], newIds);
    for (const id of ["kissa", "kissa-again"]) {
      expect(logIn(after, id)).toMatchObject({ placeId: "found-0", placeSetByUser: true });
      expect(logIn(after, id)).not.toHaveProperty("toFind");
    }
  });

  // spec/features/timeline.md, "Logs in the timeline": a log's own title stays when it gets a place.
  it("keeps the title of its own of a log of the row", () => {
    const titled = { ...trip, logs: trip.logs.map((l) => (l.id === "kissa-again" ? { ...l, title: "Second coffee" } : l)) };
    const after = applyFoundPoints(titled, [kissaAt], newIds);
    expect(logIn(after, "kissa-again")).toMatchObject({ placeId: "found-0", title: "Second coffee" });
    expect(logIn(after, "kissa")).not.toHaveProperty("title");
  });

  it("leaves rows not accepted, and every other log and photo, as they were", () => {
    const after = applyFoundPoints(trip, [kissaAt], newIds);
    for (const id of ["station", "stall", "shop", "note"]) expect(logIn(after, id)).toEqual(logIn(trip, id));
    expect(after.photos).toEqual(trip.photos);
    expect(placesToFind(after).map((r) => r.id)).toEqual(["stall", "shop"]);
  });

  it("makes one place per accepted row, numbered in the order accepted", () => {
    const after = applyFoundPoints(trip, [{ row: "shop" as LogId, lat: 35.02, lng: 135.67 }, kissaAt], newIds);
    expect(logIn(after, "shop").placeId).toBe("found-0");
    expect(logIn(after, "kissa").placeId).toBe("found-1");
    expect(after.places).toHaveLength(trip.places.length + 2);
  });

  // "It is always a new place, even a few metres from one of the trip's places."
  it("makes a new place even a few metres from one of the trip's places", () => {
    const after = applyFoundPoints(trip, [{ row: "stall" as LogId, lat: station.lat + 5 / 111_195, lng: station.lng }], newIds);
    expect(logIn(after, "stall").placeId).toBe("found-0");
    expect(after.places.find((p) => p.id === "found-0")).toMatchObject({ name: "Tofu stall", source: "manual" });
  });

  // "A log whose time's zone came from the trip's home zone keeps its date and time as the clock
  // showed them, now read in the zone at the new point."
  it("reads a time typed in the trip's home zone again in the zone at the new point, the clock unchanged", () => {
    const after = applyFoundPoints(trip, [kissaAt], newIds);
    expect(logIn(after, "kissa").time).toEqual({ instant: instantFromWallClock(wall(20, 12), tokyo), zone: tokyo, zoneSource: "coordinates" });
  });

  it("keeps a time whose zone came from elsewhere as it is", () => {
    const after = applyFoundPoints(trip, [kissaAt], newIds);
    expect(logIn(after, "kissa-again").time).toEqual(shotAt(21, 15));
  });

  it("keeps a time the user set in another zone as it is", () => {
    const userZone: LocalTime = { instant: instantFromWallClock(wall(20, 12), plus9), zone: plus9, zoneSource: "user" };
    const set = { ...trip, logs: trip.logs.map((l) => (l.id === "kissa" ? { ...l, time: userZone, timeSetByUser: true as const } : l)) };
    const after = applyFoundPoints(set, [kissaAt], newIds);
    expect(logIn(after, "kissa").time).toEqual(userZone);
    expect(logIn(after, "kissa").timeSetByUser).toBe(true);
  });

  it("keeps the time as it is when no zone was found for the point", () => {
    const after = applyFoundPoints(trip, [{ row: "kissa" as LogId, lat: 35.015, lng: 135.678 }], newIds);
    expect(logIn(after, "kissa").time).toEqual(typed(20, 12));
  });

  it("changes nothing when nothing is accepted", () => {
    expect(applyFoundPoints(trip, [], newIds)).toEqual(trip);
  });

  it("leaves no log with both a place and a place to find, and keeps every log and photo, whatever is accepted", () => {
    const accepted = fc.subarray(rows.map((r) => r.id)).chain((ids) =>
      fc.tuple(...ids.map((id) => fc.record({ row: fc.constant(id), lat: fc.double({ min: -90, max: 90, noNaN: true }), lng: fc.double({ min: -180, max: 180, noNaN: true }) }))),
    );
    fc.assert(fc.property(accepted, (points) => {
      const after = applyFoundPoints(trip, points, newIds);
      expect(after.logs.map((l) => l.id).sort()).toEqual(trip.logs.map((l) => l.id).sort());
      expect(after.photos).toEqual(trip.photos);
      expect(after.logs.filter((l) => l.placeId !== undefined && l.toFind !== undefined)).toEqual([]);
      expect(after.places).toHaveLength(trip.places.length + points.length);
      expect(placesToFind(after)).toHaveLength(rows.length - points.length);
    }));
  });
});
