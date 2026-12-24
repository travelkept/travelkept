import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { correctClock, placeFromHistory, placesMadeBy, type HistoryPoint, type HistoryStay, type LocationHistory, type Log, type LogId, type Photo, type PhotoId, type Place, type PlaceId, type TripContents, type TripId, type Zone } from "./index";

// Placing photos still without a place from location history the user imported:
// spec/features/location-history.md, "What the app does", "Marks" (a clock correction places them
// again) and "Times"; spec/features/photo-import.md, "Placing photos" (the visit, near-place and
// join rules it reuses) and "Later imports fill in, never undo" (which photos may be placed).
// What a user sees of it is in tests/e2e/both-location-history.spec.ts.
//
// Signature, exported from src/domain/index.ts:
//
//   interface HistoryStay { start: number; end: number; lat: number; lng: number }   // epoch ms
//   interface HistoryPoint { instant: number; lat: number; lng: number }
//   interface LocationHistory { stays: HistoryStay[]; points: HistoryPoint[] }
//   placeFromHistory(contents, history, now): {
//     contents: TripContents;
//     summary: { fromHistory; estimated; stillUnplaced; nothingToPlace; outsideSpan };
//     span?: { first: LocalTime; last: LocalTime };
//   }
//
// Results are compared by structure (which photos share a log, places, marks), not by the
// identifiers it makes up.

const plus9: Zone = { kind: "offset", minutes: 540 };
const tripId = "trip-1" as TripId;
const NOW = 5_000;
const MINUTE = 60_000;

/** The instant of `hour:minute` on 1 October 2026 at +09:00. */
const T = (hour: number, minute = 0, second = 0) => Date.UTC(2026, 9, 1, hour - 9, minute, second);
const at = (instant: number) => ({ instant, zone: plus9, zoneSource: "metadata" }) as const;

// A hotel in Kyoto, a spot `meters` north of it, and two made-up spots far from it.
const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 35.0, lng: 135.75, name: "Hotel", source: "search" };
const north = (meters: number) => ({ lat: hotel.lat + meters / 111_195, lng: hotel.lng });
/** A shrine about 5.5 km north of the hotel. */
const shrine = { lat: 35.05, lng: 135.75 };
/** A lake about 9 km east of the hotel. */
const lake = { lat: 35.0, lng: 135.85 };
const present = (p: { lat: number; lng: number }) => ({ kind: "present", lat: p.lat, lng: p.lng }) as const;
const absent = { kind: "absent" } as const;

function log(id: string, instant: number, fields: Partial<Log> = {}): Log {
  return { id: id as LogId, tripId, time: at(instant), createdAt: 0, ...fields };
}
function photo(id: string, logId: string, instant: number, fields: Partial<Photo> = {}): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: `hash-${id}`, time: at(instant), timeSource: "metadata", coords: absent, ...fields };
}

/** The hotel in the morning, at 09:00, placed from a photo's own coordinates. */
const morning = log("morning", T(9), { placeId: hotel.id });
const morningPhoto = photo("m1", "morning", T(9), { coords: present(hotel) });
/** The hotel in the evening, at 20:00. */
const evening = log("evening", T(20), { placeId: hotel.id });
const eveningPhoto = photo("e1", "evening", T(20), { coords: present(hotel) });

/** A row an import left with no place: one log holding photos without coordinates. */
function row(id: string, ...photos: [string, number, Partial<Photo>?][]): { log: Log; photos: Photo[] } {
  const first = Math.min(...photos.map(([, instant]) => instant));
  return { log: log(id, first, { todo: ["no-place"] }), photos: photos.map(([pid, instant, fields]) => photo(pid, id, instant, fields)) };
}

/** A trip from the morning to the evening at the hotel, with `items` between. */
function trip(...items: { log: Log; photos: Photo[] }[]): TripContents {
  return {
    trip: { id: tripId, name: "Kyoto", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
    places: [hotel],
    logs: [morning, ...items.map((i) => i.log), evening],
    photos: [morningPhoto, ...items.flatMap((i) => i.photos), eveningPhoto],
  };
}

const stay = (start: number, end: number, p: { lat: number; lng: number }): HistoryStay => ({ start, end, lat: p.lat, lng: p.lng });
const point = (instant: number, p: { lat: number; lng: number }): HistoryPoint => ({ instant, lat: p.lat, lng: p.lng });
const history = (stays: HistoryStay[], points: HistoryPoint[] = []): LocationHistory => ({ stays, points });

const run = (c: TripContents, h: LocationHistory, now = NOW) => placeFromHistory(c, h, now);
const after = (c: TripContents, h: LocationHistory, now = NOW) => run(c, h, now).contents;

function photoOf(c: TripContents, id: string): Photo {
  const p = c.photos.find((x) => x.id === id);
  if (!p) throw new Error(`no photo ${id}`);
  return p;
}
function logOf(c: TripContents, id: string): Log {
  const logId = photoOf(c, id).logId;
  const l = c.logs.find((x) => x.id === logId);
  if (!l) throw new Error(`photo ${id} is in a log that is not in the trip`);
  return l;
}
function placeOf(c: TripContents, id: string): Place | undefined {
  const placeId = logOf(c, id).placeId;
  return placeId === undefined ? undefined : c.places.find((p) => p.id === placeId);
}
const together = (c: TripContents, ...ids: string[]) => new Set(ids.map((id) => photoOf(c, id).logId)).size === 1;
/** Whether the photo is placed at about `p`, within a metre. */
function expectAt(c: TripContents, id: string, p: { lat: number; lng: number }) {
  const place = placeOf(c, id);
  expect(place, `photo ${id} has a place`).toBeDefined();
  expect(place?.lat).toBeCloseTo(p.lat, 5);
  expect(place?.lng).toBeCloseTo(p.lng, 5);
}
/** Whether the photo is still on the to-do list with no place, unmarked. */
function expectUnplaced(c: TripContents, id: string) {
  expect(logOf(c, id).placeId, `photo ${id} has no place`).toBeUndefined();
  expect(logOf(c, id).todo, `photo ${id} is on the to-do list`).toContain("no-place");
  expect(photoOf(c, id).estimated, `photo ${id} is not marked`).toBeUndefined();
}

describe("placeFromHistory: where the user was", () => {
  // "inside a stay at a place, that place's point"
  it("places a photo taken during a stay at the stay's point, marked as estimated from history", () => {
    const c = after(trip(row("row", ["u1", T(12)])), history([stay(T(11), T(13), shrine)]));
    expectAt(c, "u1", shrine);
    expect(photoOf(c, "u1").estimated).toBe("history");
    expect(logOf(c, "u1").todo ?? []).toEqual([]);
  });

  // "while moving, a point between the recorded positions just before and after, in proportion to the time"
  it("places a photo taken while moving between the positions just before and after, in proportion to the time", () => {
    const from = { lat: 35.1, lng: 135.7 };
    const to = { lat: 35.2, lng: 135.9 };
    const c = after(trip(row("row", ["u1", T(12, 15)])), history([], [point(T(12), from), point(T(13), to)]));
    // A quarter of the way, by time.
    expectAt(c, "u1", { lat: 35.125, lng: 135.75 });
    expect(photoOf(c, "u1").estimated).toBe("history");
  });

  it("uses the positions just before and after, not ones further away", () => {
    const c = after(
      trip(row("row", ["u1", T(12, 30)])),
      history([], [point(T(11), lake), point(T(12), shrine), point(T(13), shrine), point(T(13, 30), lake)]),
    );
    expectAt(c, "u1", shrine);
  });

  it("places a photo taken at the moment of a recorded position at that position", () => {
    const c = after(trip(row("row", ["u1", T(12)])), history([], [point(T(11, 30), lake), point(T(12), shrine), point(T(12, 30), lake)]));
    expectAt(c, "u1", shrine);
  });

  // "a stay's start and end count as inside it"
  it("counts a stay's start and end as inside it", () => {
    const c = after(
      trip(row("a", ["start", T(12)]), row("b", ["end", T(14)])),
      history([stay(T(12), T(14), shrine)], [point(T(11, 59), lake), point(T(14, 1), lake)]),
    );
    expectAt(c, "start", shrine);
    expectAt(c, "end", shrine);
  });

  // "a stay wins over a recorded position at the same moment"
  it("prefers a stay over a recorded position at the same moment", () => {
    const c = after(trip(row("row", ["u1", T(12)])), history([stay(T(11), T(13), shrine)], [point(T(11, 59), lake), point(T(12), lake), point(T(12, 1), lake)]));
    expectAt(c, "u1", shrine);
  });

  // "A photo with no recorded position on both sides of its time ... stays on the to-do list"
  it("leaves a photo with recorded positions on one side only of its time on the to-do list", () => {
    const before = run(trip(row("a", ["u1", T(12)])), history([], [point(T(11), shrine), point(T(11, 50), shrine)]));
    expectUnplaced(before.contents, "u1");
    expect(before.summary).toMatchObject({ fromHistory: 0, stillUnplaced: 1 });
    const afterOnly = after(trip(row("a", ["u1", T(12)])), history([], [point(T(12, 10), shrine), point(T(13), shrine)]));
    expectUnplaced(afterOnly, "u1");
  });

  // "... or whose positions before and after are more than 2 hours apart"
  it("leaves a photo whose positions before and after are more than 2 hours apart, and places it at exactly 2 hours", () => {
    const far = after(trip(row("row", ["u1", T(12)])), history([], [point(T(11), shrine), point(T(13, 0, 1), shrine)]));
    expectUnplaced(far, "u1");
    const twoHours = after(trip(row("row", ["u1", T(12)])), history([], [point(T(11), shrine), point(T(13), shrine)]));
    expectAt(twoHours, "u1", shrine);
  });

  it("leaves every photo where it was, and the trip as it was, when the history has nothing for them", () => {
    const c = trip(row("row", ["u1", T(12)], ["u2", T(12, 3)]));
    const result = run(c, history([], [point(T(19), shrine)]));
    expect(result.contents).toEqual(c);
    expect(result.summary).toMatchObject({ fromHistory: 0, estimated: 0, stillUnplaced: 2, nothingToPlace: false });
  });

  // "a stay's start and end count as recorded positions at its point"
  it("places a photo taken shortly after a stay ends between the stay's point and the next recorded position, in proportion to the time", () => {
    const c = after(trip(row("row", ["u1", T(12, 15)])), history([stay(T(11), T(12), shrine)], [point(T(13), lake)]));
    // A quarter of the way from the shrine to the lake, by time.
    expectAt(c, "u1", { lat: shrine.lat + (lake.lat - shrine.lat) / 4, lng: shrine.lng + (lake.lng - shrine.lng) / 4 });
    expect(photoOf(c, "u1").estimated).toBe("history");
  });

  it("places a photo taken shortly before a stay starts between the last recorded position and the stay's point, in proportion to the time", () => {
    const c = after(trip(row("row", ["u1", T(12, 45)])), history([stay(T(13), T(14), shrine)], [point(T(12), lake)]));
    // Three quarters of the way from the lake to the shrine.
    expectAt(c, "u1", { lat: lake.lat + ((shrine.lat - lake.lat) * 3) / 4, lng: lake.lng + ((shrine.lng - lake.lng) * 3) / 4 });
  });

  it("places a photo between two stays, from the end of one to the start of the next", () => {
    const c = after(trip(row("row", ["u1", T(12, 30)])), history([stay(T(11), T(12), shrine), stay(T(13), T(14), lake)]));
    expectAt(c, "u1", { lat: (shrine.lat + lake.lat) / 2, lng: (shrine.lng + lake.lng) / 2 });
  });

  // "Where stays overlap, as a visit inside a larger one does, the one that started last is where the user was."
  it("places a photo taken during a visit inside a larger stay at the visit's point, and outside it at the larger stay's", () => {
    const inside = stay(T(12), T(13), shrine);
    const larger = stay(T(10), T(16), lake);
    for (const stays of [[larger, inside], [inside, larger]]) {
      const c = after(trip(row("a", ["in", T(12, 30)]), row("b", ["out", T(14, 30)])), history(stays));
      expectAt(c, "in", shrine);
      expectAt(c, "out", lake);
    }
  });

  it("places a photo taken while two stays overlap at the one that started last, even when it ends last too", () => {
    const first = stay(T(11), T(14), lake);
    const second = stay(T(12), T(15), shrine);
    for (const stays of [[first, second], [second, first]]) {
      const c = after(trip(row("a", ["early", T(11, 30)]), row("b", ["both", T(13)]), row("c", ["late", T(14, 30)])), history(stays));
      expectAt(c, "early", lake);
      expectAt(c, "both", shrine);
      expectAt(c, "late", shrine);
    }
  });

  // "Between two positions either side of the 180th meridian, the point is on the shorter way round."
  it("places a photo between positions either side of the 180th meridian on the shorter way round", () => {
    const east = { lat: -16.8, lng: 179.9 };
    const west = { lat: -16.8, lng: -179.9 };
    const moving = history([], [point(T(12), east), point(T(13), west)]);
    /** The photo's place's longitude is `lng`, written between -180 and 180. */
    const expectLng = (c: TripContents, id: string, lng: number) => {
      const place = placeOf(c, id);
      expect(place, `photo ${id} has a place`).toBeDefined();
      const actual = place?.lng ?? NaN;
      expect(actual).toBeGreaterThanOrEqual(-180);
      expect(actual).toBeLessThanOrEqual(180);
      expect(((actual - lng + 540) % 360) - 180).toBeCloseTo(0, 5);
      expect(place?.lat).toBeCloseTo(-16.8, 5);
    };
    expectLng(after(trip(row("row", ["u1", T(12, 15)])), moving), "u1", 179.95);
    expectLng(after(trip(row("row", ["u1", T(12, 45)])), moving), "u1", -179.95);
    // The same the other way round.
    expectLng(after(trip(row("row", ["u1", T(12, 15)])), history([], [point(T(12), west), point(T(13), east)])), "u1", -179.95);
  });
});

describe("placeFromHistory: times", () => {
  // location-history.md, "Times": capture times are compared as instants, with each camera's
  // correction applied. A photo's time in the trip already carries its camera's correction.
  it("compares the photo's time as the trip holds it, with its camera's correction already applied", () => {
    const camera = "SONY ILCE-6000";
    // The camera's clock said 11:00; corrected by an hour, the photo is at 12:00.
    const c: TripContents = { ...trip(row("row", ["u1", T(12), { camera }])), trip: { ...trip().trip, cameraClocks: [{ camera, offsetMinutes: 60 }] } };
    const placed = after(c, history([stay(T(10, 30), T(11, 30), lake), stay(T(11, 45), T(12, 15), shrine)]));
    expectAt(placed, "u1", shrine);
  });

  it("compares instants, whatever zone the photo was in", () => {
    const utc: Zone = { kind: "offset", minutes: 0 };
    const c = trip(row("row", ["u1", T(12), { time: { instant: T(12), zone: utc, zoneSource: "trip" } }]));
    expectAt(after(c, history([stay(T(11, 45), T(12, 15), shrine)])), "u1", shrine);
  });

  // "Reads only the part of the history within the trip's span ... with 6 hours' margin either side"
  it("uses positions within 6 hours before the trip's first moment", () => {
    // The trip's first moment is the photo itself, at 09:00.
    const c: TripContents = { ...trip(), logs: [log("row", T(9), { todo: ["no-place"] }), evening], photos: [photo("u1", "row", T(9)), eveningPhoto] };
    const placed = after(c, history([], [point(T(7, 30), shrine), point(T(9, 10), shrine)]));
    expectAt(placed, "u1", shrine);
  });

  it("says when the history holds no position within the trip's span and 6 hours either side", () => {
    // The trip runs from 09:00 to 20:00: from 03:00 to 02:00 the next day with the margin.
    const c = trip(row("row", ["u1", T(12)]));
    const outside = run(c, history([stay(T(1), T(2, 59), shrine)], [point(T(2, 59), shrine), point(T(26, 1), shrine)]));
    expect(outside.summary.outsideSpan).toBe(true);
    expect(outside.summary.fromHistory).toBe(0);
    expect(outside.contents).toEqual(c);
    expect(outside.span?.first.instant).toBe(T(9));
    expect(outside.span?.last.instant).toBe(T(20));

    expect(run(c, history([], [point(T(3, 1), shrine)])).summary.outsideSpan).toBe(false);
    expect(run(c, history([], [point(T(25, 59), shrine)])).summary.outsideSpan).toBe(false);
    expect(run(c, history([stay(T(2), T(3, 30), shrine)])).summary.outsideSpan).toBe(false);
  });

  it("takes the trip's span from its logs too, a log written by hand among them", () => {
    const written = log("note", T(23), { placeId: hotel.id, description: "Night walk" });
    const c0 = trip(row("row", ["u1", T(12)]));
    const c: TripContents = { ...c0, logs: [...c0.logs, written] };
    // 04:30 the next day is within 6 hours of 23:00, though not of the last photo at 20:00.
    expect(run(c, history([], [point(T(28, 30), shrine)])).summary.outsideSpan).toBe(false);
  });
});

describe("placeFromHistory: which photos", () => {
  // "First it places what the photos around them now agree on, as an import does"
  it("first places photos the photos around them now agree on, from their neighbours, before the history", () => {
    // The user has since placed the 12:30 row at the hotel by hand, so it vouches at its own time.
    const c = trip(
      { log: log("lunch", T(11, 50), { placeId: hotel.id }), photos: [photo("l1", "lunch", T(11, 50), { coords: present(hotel) })] },
      row("row", ["u1", T(12)]),
      { log: log("placed", T(12, 30), { placeId: hotel.id, placeSetByUser: true }), photos: [photo("p1", "placed", T(12, 30))] },
    );
    const result = run(c, history([stay(T(11), T(13), shrine)]));
    expect(placeOf(result.contents, "u1")?.id).toBe(hotel.id);
    expect(photoOf(result.contents, "u1").estimated).toBe("neighbours");
    expect(result.summary).toMatchObject({ estimated: 1, fromHistory: 0, stillUnplaced: 0 });
  });

  it("places a photo whose coordinates the device removed", () => {
    const c = after(trip(row("row", ["u1", T(12), { coords: { kind: "stripped" } }])), history([stay(T(11), T(13), shrine)]));
    expectAt(c, "u1", shrine);
  });

  it("never moves a photo whose time came from the file", () => {
    const c = trip({ log: log("row", T(12), { todo: ["no-place", "time-from-file"] }), photos: [photo("f1", "row", T(12), { timeSource: "file" })] });
    const result = run(c, history([stay(T(11), T(13), shrine)]));
    expect(result.contents).toEqual(c);
    expect(result.summary).toMatchObject({ fromHistory: 0, stillUnplaced: 0, nothingToPlace: true });
  });

  it("never moves a photo placed from its own coordinates, nor one already estimated", () => {
    const c = trip({
      log: log("lunch", T(12), { placeId: hotel.id }),
      photos: [photo("own", "lunch", T(12), { coords: present(hotel) }), photo("est", "lunch", T(12, 10), { estimated: "neighbours" })],
    });
    const result = run(c, history([stay(T(11), T(13), shrine)]));
    expect(result.contents).toEqual(c);
    expect(result.summary.nothingToPlace).toBe(true);
  });

  // "the photos of a log the user dealt with" (photo-import.md: placed, confirmed, edited, split or
  // moved photos in or out of, or written a description on)
  for (const [what, fields] of [
    ["whose time the user set", { timeSetByUser: true }],
    ["whose photos the user moved", { photosSetByUser: true }],
    ["the user wrote a description on", { description: "Somewhere by the river" }],
  ] as const) {
    it(`never moves the photos of a log with no place ${what}`, () => {
      const c = trip({ log: log("row", T(12), { todo: ["no-place"], ...fields }), photos: [photo("u1", "row", T(12))] });
      const result = run(c, history([stay(T(11), T(13), shrine)]));
      expect(result.contents).toEqual(c);
      expect(result.summary.nothingToPlace).toBe(true);
    });
  }

  it("never moves the photos of a log with a place to find", () => {
    const c = trip({ log: log("row", T(12), { toFind: { name: "Kibune shrine", area: "Kyoto" } }), photos: [photo("u1", "row", T(12))] });
    const result = run(c, history([stay(T(11), T(13), shrine)]));
    expect(result.contents).toEqual(c);
    expect(result.summary.nothingToPlace).toBe(true);
  });

  it("says when no photo in the trip is waiting for a place", () => {
    const result = run(trip(), history([stay(T(11), T(13), shrine)]));
    expect(result.summary).toEqual({ fromHistory: 0, estimated: 0, stillUnplaced: 0, nothingToPlace: true, outsideSpan: false });
    expect(result.contents).toEqual(trip());
  });

  it("counts the photos placed from history, and those it could have placed but did not", () => {
    const c = trip(row("a", ["u1", T(12)], ["u2", T(12, 3)]), row("b", ["u3", T(16)]));
    const result = run(c, history([stay(T(11), T(13), shrine)]));
    expect(result.summary).toMatchObject({ fromHistory: 2, estimated: 0, stillUnplaced: 1, nothingToPlace: false, outsideSpan: false });
  });
});

describe("placeFromHistory: places and logs", () => {
  // "It goes to a place of the trip within a short walk of its point, as a visit does"
  it("puts a photo whose point is within a short walk of a place of the trip at that place", () => {
    const c = after(trip(row("row", ["u1", T(14)])), history([stay(T(13), T(15), north(60))]));
    expect(placeOf(c, "u1")?.id).toBe(hotel.id);
    expect(c.places).toHaveLength(1);
  });

  it("otherwise makes a new place at its point, marked as inferred and unnamed", () => {
    const c = after(trip(row("row", ["u1", T(14)])), history([stay(T(13), T(15), north(300))]));
    const place = placeOf(c, "u1");
    expect(place?.id).not.toBe(hotel.id);
    expect(place).toMatchObject({ source: "inferred", tripId });
    expect(place?.name).toBeUndefined();
    expectAt(c, "u1", north(300));
  });

  // "New places, made from a stay or from a point while moving, are named from points of interest
  // as an import names its new places": both are new, unnamed, inferred places alike.
  it("makes a new unnamed place from a stay and from a point while moving alike", () => {
    const result = run(
      trip(row("a", ["u1", T(12)]), row("b", ["u2", T(16)])),
      history([stay(T(11), T(13), shrine)], [point(T(15, 50), lake), point(T(16, 10), lake)]),
    );
    const fromStay = placeOf(result.contents, "u1");
    const fromPoint = placeOf(result.contents, "u2");
    expect(fromStay).toMatchObject({ source: "inferred", tripId });
    expect(fromPoint).toMatchObject({ source: "inferred", tripId });
    expect(fromStay?.name).toBeUndefined();
    expect(fromPoint?.name).toBeUndefined();
    expect(fromStay?.id).not.toBe(fromPoint?.id);
  });

  // "Photos placed close together in place and time form a visit, as photos with coordinates do."
  it("puts photos placed close together in place and time into one log", () => {
    const c = after(trip(row("a", ["u1", T(12)], ["u2", T(12, 3)]), row("b", ["u3", T(12, 25)])), history([stay(T(11), T(13), shrine)]));
    expect(together(c, "u1", "u2", "u3")).toBe(true);
    expect(c.places.filter((p) => p.source === "inferred")).toHaveLength(1);
    expect(logOf(c, "u1").time.instant).toBe(T(12));
  });

  // A walk recorded as positions, as a phone records one: photos a minute apart get points more
  // than a visit's step apart but within a short walk of one another. Placed while moving, each
  // visit keeps its own point, and a place made from a point while moving is never one another
  // visit placed while moving goes to
  // (location-history.md, "What the app does": "A photo placed from a point while moving ... keeps
  // its own point"; this test once expected one log at one place, before that decision).
  it("puts photos placed a minute apart while walking, more than a visit's step apart, at places of their own in two logs", () => {
    const walk = (meters: number) => ({ lat: shrine.lat + meters / 111_195, lng: shrine.lng });
    const c = after(
      // 60 m a minute: u1 at 360 m, u2 at 420 m, u3 at 450 m.
      trip(row("a", ["u1", T(13, 26)]), row("b", ["u2", T(13, 27)], ["u3", T(13, 27, 30)])),
      history([], [point(T(13, 20), walk(0)), point(T(13, 30), walk(600))]),
    );
    // u2 and u3, 30 m apart, are one visit, at u2's point; u1, 60 m before, is another.
    expect(together(c, "u2", "u3")).toBe(true);
    expect(together(c, "u1", "u2")).toBe(false);
    expectAt(c, "u1", walk(360));
    expectAt(c, "u2", walk(420));
    expect(c.places.filter((p) => p.source === "inferred")).toHaveLength(2);
    expect(logOf(c, "u2").time.instant).toBe(T(13, 27));
    expect(c.photos.filter((p) => p.estimated === "history")).toHaveLength(3);
  });

  it("does not join a log it just started when a photo it placed puts the user elsewhere in between", () => {
    const c = after(
      trip(row("a", ["u1", T(12)]), row("b", ["u2", T(12, 10)]), row("c", ["u3", T(12, 20)])),
      history([stay(T(11, 55), T(12, 5), shrine), stay(T(12, 8), T(12, 12), lake), stay(T(12, 15), T(12, 25), shrine)]),
    );
    expect(placeOf(c, "u1")?.id).toBe(placeOf(c, "u3")?.id);
    expect(together(c, "u1", "u3")).toBe(false);
  });

  it("joins a log it just started at the same place later the same day when no photo is elsewhere in between", () => {
    const c = after(trip(row("a", ["u1", T(12)]), row("b", ["u2", T(15)])), history([stay(T(11, 55), T(12, 5), shrine), stay(T(14, 55), T(15, 5), shrine)]));
    expect(together(c, "u1", "u2")).toBe(true);
  });

  it("puts photos placed far apart into logs of their own", () => {
    const c = after(trip(row("row", ["u1", T(12)], ["u2", T(12, 3)])), history([stay(T(11), T(12, 1), shrine), stay(T(12, 2), T(13), lake)]));
    expect(together(c, "u1", "u2")).toBe(false);
    expectAt(c, "u1", shrine);
    expectAt(c, "u2", lake);
  });

  // "A visit joins the log already at its place when the user went nowhere else in between, by the
  // same rule as an import's visits"
  it("joins the log already at the place when the user went nowhere else in between", () => {
    const c = after(
      trip({ log: log("lunch", T(11, 50), { placeId: hotel.id }), photos: [photo("l1", "lunch", T(11, 50), { coords: present(hotel) })] }, row("row", ["u1", T(12)])),
      history([stay(T(11), T(13), north(40))]),
    );
    expect(logOf(c, "u1").id).toBe("lunch");
    expect(photoOf(c, "u1").estimated).toBe("history");
  });

  it("starts a log of its own at the place when the user went somewhere else in between", () => {
    const shrinePlace: Place = { id: "shrine-place" as PlaceId, tripId, ...shrine, name: "Shrine", source: "search" };
    const c0 = trip(
      { log: log("lunch", T(11, 40), { placeId: hotel.id }), photos: [photo("l1", "lunch", T(11, 40), { coords: present(hotel) })] },
      { log: log("walk", T(11, 50), { placeId: "shrine-place" as PlaceId }), photos: [photo("w1", "walk", T(11, 50), { coords: present(shrine) })] },
      row("row", ["u1", T(12)]),
    );
    const c = after({ ...c0, places: [hotel, shrinePlace] }, history([stay(T(11, 55), T(13), north(40))]));
    expect(placeOf(c, "u1")?.id).toBe(hotel.id);
    expect(logOf(c, "u1").id).not.toBe("lunch");
    expect(logOf(c, "u1").id).not.toBe("walk");
  });

  // photo-import.md "One log per visit": the same place on the same day, nothing elsewhere between.
  it("joins the log nearest in time at the place earlier the same day when nothing is between", () => {
    const c = after(trip(row("row", ["u1", T(14)])), history([stay(T(13), T(15), north(40))]));
    expect(placeOf(c, "u1")?.id).toBe(hotel.id);
    expect(logOf(c, "u1").id).toBe("morning");
  });

  it("never joins a log the user wrote", () => {
    const note = log("note", T(11, 55), { placeId: hotel.id, description: "Tea" });
    const c0 = trip(row("row", ["u1", T(12)]));
    const c = after({ ...c0, logs: [...c0.logs, note] }, history([stay(T(11), T(13), north(40))]));
    expect(placeOf(c, "u1")?.id).toBe(hotel.id);
    expect(logOf(c, "u1").id).not.toBe("note");
    expect(c.logs.find((l) => l.id === "note")).toEqual(note);
  });

  // "Rows of photos with no place that the history emptied go"
  it("removes a row whose photos it placed", () => {
    const c = after(trip(row("row", ["u1", T(12)], ["u2", T(12, 3)])), history([stay(T(11), T(13), shrine)]));
    expect(c.logs.some((l) => l.id === "row")).toBe(false);
    expect(c.photos).toHaveLength(4);
  });

  // "a row it placed only some photos of keeps the rest, its time following its earliest remaining photo"
  it("keeps the photos it did not place in their row, at the time of the earliest of them", () => {
    const c = after(trip(row("row", ["u1", T(12)], ["u2", T(12, 4)], ["u3", T(12, 8)])), history([stay(T(11), T(12, 1), shrine)]));
    expectAt(c, "u1", shrine);
    expectUnplaced(c, "u2");
    expect(together(c, "u2", "u3")).toBe(true);
    expect(logOf(c, "u2").time.instant).toBe(T(12, 4));
  });

  // "... and they are chained again by the trip's gap"
  it("chains the photos it left again by the trip's gap, so a row it placed the middle of splits", () => {
    const c = after(trip(row("row", ["u1", T(12)], ["u2", T(12, 4)], ["u3", T(12, 8)])), history([stay(T(12, 3), T(12, 5), shrine)]));
    expectAt(c, "u2", shrine);
    expectUnplaced(c, "u1");
    expectUnplaced(c, "u3");
    // Eight minutes apart, more than the five-minute gap.
    expect(together(c, "u1", "u3")).toBe(false);
  });

  // "A photo placed from the history does not vouch for its place, as no estimated photo does."
  it("does not let photos it placed vouch for their place in a later pass", () => {
    const c0 = trip(row("row", ["u1", T(12)]), row("mid", ["u2", T(12, 20)]), row("late", ["u3", T(12, 40)]));
    const first = after(c0, history([stay(T(11, 50), T(12, 5), shrine)]));
    const second = after(first, history([stay(T(12, 35), T(12, 45), shrine)]), NOW + 1);
    expectAt(second, "u1", shrine);
    expectAt(second, "u3", shrine);
    // Between two photos at the shrine 40 minutes apart, but both placed from history: not estimated.
    const third = after(second, history([], [point(T(19), lake)]), NOW + 2);
    expectUnplaced(third, "u2");
  });

  // "In the trip itself it keeps only what it uses ... The history is never written to trip.json."
  it("stores nothing of the history but the places it gave photos", () => {
    const unused = { lat: 35.4321, lng: 135.9876 };
    const result = run(trip(row("row", ["u1", T(12)])), history([stay(T(11), T(13), shrine), stay(T(15), T(16), unused)], [point(T(14), unused), point(T(17), unused)]));
    expect(Object.keys(result.contents).sort()).toEqual(["logs", "photos", "places", "trip"]);
    expect(result.contents.places).toHaveLength(2);
    const text = JSON.stringify(result.contents);
    expect(text).not.toContain("35.4321");
    expect(text).not.toContain("135.9876");
  });
});

describe("placeFromHistory: a camera clock correction afterwards", () => {
  const camera = "SONY ILCE-6000";

  // location-history.md, "Marks": "A camera clock correction places such photos again like any
  // estimated photo of that camera ... from their neighbours, or back to 'No place'."
  it("puts a photo placed from history back to no place when nothing around its new time places it", () => {
    const placed = after(trip(row("row", ["u1", T(12), { camera }])), history([stay(T(11), T(12, 30), shrine)]));
    expect(photoOf(placed, "u1").estimated).toBe("history");
    const corrected = correctClock(placed, camera, 60, NOW + 1);
    expect(photoOf(corrected, "u1").time.instant).toBe(T(13));
    expectUnplaced(corrected, "u1");
  });

  it("places a photo placed from history again from its neighbours at its new time", () => {
    const placed = after(
      trip(
        row("row", ["u1", T(12), { camera }]),
        { log: log("tea", T(12, 40), { placeId: hotel.id }), photos: [photo("t1", "tea", T(12, 40), { coords: present(hotel) }), photo("t2", "tea", T(13, 20), { coords: present(hotel) })] },
      ),
      history([stay(T(11), T(12, 30), shrine)]),
    );
    expectAt(placed, "u1", shrine);
    const corrected = correctClock(placed, camera, 60, NOW + 1);
    expect(placeOf(corrected, "u1")?.id).toBe(hotel.id);
    expect(photoOf(corrected, "u1").estimated).toBe("neighbours");
  });

  // trip-format.md, "Identifiers are opaque strings … unique within their list": after a correction
  // sends a photo back to no place, a later history import makes a new place for it, beside the one
  // the first import made for the same photo, which the trip still holds.
  it("gives a place made again for a photo a correction sent back to no place an identifier of its own", () => {
    const placed = after(trip(row("row", ["u1", T(12), { camera }])), history([stay(T(11), T(12, 30), shrine)]));
    const corrected = correctClock(placed, camera, 60, NOW + 1);
    expectUnplaced(corrected, "u1");
    const again = after(corrected, history([stay(T(12, 50), T(13, 10), lake)]), NOW + 2);
    expectAt(again, "u1", lake);
    const ids = again.places.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// location-history.md, "What the app does": for photos placed from the history, a stay of the
// history elsewhere, or a photo or log vouching for another place, between two of them ends their
// visit and keeps a visit out of a log at its place across it (the user's decision, December 2026).
// photo-import.md, "Visits" and "One log per visit"; open-questions.md, "Close enough".
describe("placeFromHistory: a stay elsewhere", () => {
  /** A spot `meters` north of the shrine. */
  const nearShrine = (meters: number) => ({ lat: shrine.lat + meters / 111_195, lng: shrine.lng });
  /** A teahouse already in the trip, at the shrine. */
  const teahouse: Place = { id: "teahouse" as PlaceId, tripId, ...shrine, name: "Teahouse", source: "search" };
  /** The lake as a place already in the trip. */
  const lakePlace: Place = { id: "lake-place" as PlaceId, tripId, ...lake, name: "Lake", source: "search" };
  /** The trip of `trip(...)` with `places` beside the hotel. */
  const tripWith = (places: Place[], ...items: { log: Log; photos: Photo[] }[]): TripContents => ({ ...trip(...items), places: [hotel, ...places] });
  /** A log already in the trip at `place`, with photos placed from their own coordinates at `instants`. */
  const located = (id: string, place: Place, ...instants: number[]) => ({
    log: log(id, Math.min(...instants), { placeId: place.id }),
    photos: instants.map((instant, i) => photo(`${id}-${String(i)}`, id, instant, { coords: present(place) })),
  });
  /** Metres between two points close together, as the crow flies. */
  const metersBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
    Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111_195;
  const samePlace = (c: TripContents, a: string, b: string) => {
    const pa = placeOf(c, a)?.id;
    expect(pa, `photo ${a} has a place`).toBeDefined();
    expect(placeOf(c, b)?.id).toBe(pa);
  };

  // Two photos at the shrine at 12:00 and 12:15, each inside a stay there.
  const twoAtShrine = () => trip(row("a", ["u1", T(12)]), row("b", ["u2", T(12, 15)]));
  const shrineStays = [stay(T(11, 55), T(12, 2), shrine), stay(T(12, 13), T(12, 20), shrine)];

  it("puts photos at one place before and after a stay elsewhere into two logs at that place", () => {
    const c = after(twoAtShrine(), history([...shrineStays, stay(T(12, 5), T(12, 10), lake)]));
    expectAt(c, "u1", shrine);
    samePlace(c, "u1", "u2");
    expect(together(c, "u1", "u2")).toBe(false);
    expect(photoOf(c, "u2").estimated).toBe("history");
  });

  it("keeps photos at one place in one log when the history has no stay elsewhere between them", () => {
    const c = after(twoAtShrine(), history(shrineStays));
    expect(together(c, "u1", "u2")).toBe(true);
  });

  // "Only stays count, never recorded positions: a GPX track ... has no stays and ends no visit."
  it("keeps photos in one log when only recorded positions, as in a GPX track, go far away and back between them", () => {
    const c = after(
      twoAtShrine(),
      history([], [point(T(11, 55), shrine), point(T(12, 2), shrine), point(T(12, 6), lake), point(T(12, 9), lake), point(T(12, 13), shrine), point(T(12, 20), shrine)]),
    );
    expectAt(c, "u2", shrine);
    expect(together(c, "u1", "u2")).toBe(true);
  });

  // "A stay is elsewhere when a photo at its point would go to another place or to a new one":
  // a stay within a short walk of the place goes to that place (open-questions.md, "Telling two
  // places apart a short walk from each other").
  it("keeps photos in one log across a stay within a short walk of their place", () => {
    const c = after(tripWith([teahouse], row("a", ["u1", T(12)]), row("b", ["u2", T(12, 15)])), history([...shrineStays, stay(T(12, 5), T(12, 10), nearShrine(70))]));
    expect(placeOf(c, "u1")?.id).toBe(teahouse.id);
    expect(together(c, "u1", "u2")).toBe(true);
  });

  it("puts photos into two logs across a stay a short walk from their place but nearer another place of the trip", () => {
    // The stay is 80 m from the teahouse and 70 m from the kiosk.
    const kiosk: Place = { id: "kiosk" as PlaceId, tripId, ...nearShrine(150), name: "Kiosk", source: "search" };
    const c = after(tripWith([teahouse, kiosk], row("a", ["u1", T(12)]), row("b", ["u2", T(12, 15)])), history([...shrineStays, stay(T(12, 5), T(12, 10), nearShrine(80))]));
    expect(placeOf(c, "u1")?.id).toBe(teahouse.id);
    expect(placeOf(c, "u2")?.id).toBe(teahouse.id);
    expect(together(c, "u1", "u2")).toBe(false);
  });

  it("puts photos into two logs across a stay a short walk from their place but nearer a place this import made for another visit", () => {
    // An hour earlier, a visit 110 m north of the shrine makes a place there; the stay between
    // the later photos is 80 m from their place and 30 m from that one.
    const c = after(
      trip(row("early", ["u0", T(11)]), row("a", ["u1", T(12)]), row("b", ["u2", T(12, 15)])),
      history([stay(T(10, 55), T(11, 5), nearShrine(110)), ...shrineStays, stay(T(12, 5), T(12, 10), nearShrine(80))]),
    );
    expect(placeOf(c, "u0")?.id).not.toBe(placeOf(c, "u1")?.id);
    samePlace(c, "u1", "u2");
    expect(together(c, "u1", "u2")).toBe(false);
  });

  // "... and it is more than a visit's step from both photos. So a stay along a large site the
  // photos walk through, or a stay that placed one of them, never ends their visit"
  describe("a walk through a large site", () => {
    /** Photos every four minutes, each inside a stay of its own, at `meters` north of the shrine. */
    const walk = (meters: number[]) => ({
      c: trip(...meters.map((_, i) => row(`r${String(i)}`, [`w${String(i)}`, T(12, 1 + 4 * i)]))),
      stays: meters.map((m, i) => stay(T(12, 4 * i), T(12, 4 * i + 3), nearShrine(m))),
    });

    it("keeps a visit chained through stays 45 m apart in one log, though its far end is more than a short walk from its place", () => {
      const { c, stays } = walk([0, 45, 90, 135]);
      const placed = after(c, history(stays));
      expect(together(placed, "w0", "w1", "w2", "w3")).toBe(true);
    });

    it("keeps a visit in one log across a stay with no photo a few metres from the photos either side of it, though it would make a new place", () => {
      const { c, stays } = walk([0, 45, 90, 135, 150]);
      // Between the 135 m and 150 m photos (12:13 and 12:17), a stay 142 m north: 7 m and 8 m from them.
      const placed = after(c, history([...stays.slice(0, 4), stay(T(12, 15), T(12, 15, 30), nearShrine(142)), ...stays.slice(4)]));
      expect(together(placed, "w0", "w1", "w2", "w3", "w4")).toBe(true);
    });

    // "The later part of an ended visit is a visit like any other: it goes to a place within a
    // short walk of its photos, otherwise to a new one"
    it("gives the later part of a visit ended by a stay elsewhere a place of its own when it is more than a short walk from the first", () => {
      const { c, stays } = walk([0, 45, 90, 135, 150]);
      const placed = after(c, history([...stays.slice(0, 4), stay(T(12, 15), T(12, 15, 30), lake), ...stays.slice(4)]));
      expect(together(placed, "w0", "w1", "w2", "w3")).toBe(true);
      expect(together(placed, "w3", "w4")).toBe(false);
      // Its place is within a short walk of its photo: the first part's, only if that is.
      const place = placeOf(placed, "w4");
      expect(place, "w4 has a place").toBeDefined();
      expect(metersBetween(place ?? hotel, nearShrine(150))).toBeLessThanOrEqual(100);
    });

    it("makes a new place, looked up as every new place is, for a later part at a stay", () => {
      const { c, stays } = walk([0, 45, 90, 135, 150]);
      const result = run(c, history([...stays.slice(0, 4), stay(T(12, 15), T(12, 15, 30), lake), ...stays.slice(4)]));
      const later = placeOf(result.contents, "w4");
      expect(later?.id).not.toBe(placeOf(result.contents, "w0")?.id);
      expect(placesMadeBy(c, result.contents).map((p) => p.id)).toContain(later?.id);
    });

    // "... more than a visit's step from both photos": a stay near one of them does not end the visit.
    it("keeps a visit in one log across a stay elsewhere within a visit's step of only one of the photos", () => {
      const { c, stays } = walk([0, 45, 90, 135]);
      const placed = after(c, history([...stays, stay(T(12, 11, 20), T(12, 11, 40), nearShrine(160))]));
      expect(together(placed, "w0", "w1", "w2", "w3")).toBe(true);
    });

    // "Near an existing place": a visit's place is within a short walk of one of its photos. The
    // whole walk went to a place near its far end; ended, the first part is a visit of its own.
    it("gives the first part of a visit ended by a stay elsewhere a place within a short walk of its photos", () => {
      const gate: Place = { id: "gate" as PlaceId, tripId, ...nearShrine(200), name: "Gate", source: "search" };
      const { c, stays } = walk([0, 45, 90, 135, 150]);
      const placed = after({ ...c, places: [...c.places, gate] }, history([...stays.slice(0, 2), stay(T(12, 7, 10), T(12, 7, 40), lake), ...stays.slice(2)]));
      expect(together(placed, "w0", "w1")).toBe(true);
      expect(together(placed, "w1", "w2")).toBe(false);
      expect(placeOf(placed, "w3")?.id).toBe(gate.id);
      const first = placeOf(placed, "w0");
      expect(first?.id).not.toBe(gate.id);
      expect(Math.min(metersBetween(first ?? gate, nearShrine(0)), metersBetween(first ?? gate, nearShrine(45)))).toBeLessThanOrEqual(100);
    });
  });

  // "A photo or log already in the trip that vouches for another place between two of these
  // photos does the same" (photo-import.md, "No coordinates": what vouches).
  it("puts photos at one spot five minutes apart into two logs when a photo with coordinates at another place was taken between them", () => {
    const c = after(
      tripWith([lakePlace], row("a", ["u1", T(12)]), located("pier", lakePlace, T(12, 2)), row("b", ["u2", T(12, 5)])),
      history([stay(T(11, 55), T(12, 10), shrine)]),
    );
    expectAt(c, "u1", shrine);
    samePlace(c, "u1", "u2");
    expect(together(c, "u1", "u2")).toBe(false);
  });

  it("puts photos at one spot five minutes apart into two logs when a log with photos whose place the user set is at another place between them", () => {
    const set = { log: log("boat", T(12, 2), { placeId: lakePlace.id, placeSetByUser: true }), photos: [photo("b1", "boat", T(12, 2))] };
    const c = after(tripWith([lakePlace], row("a", ["u1", T(12)]), set, row("b", ["u2", T(12, 5)])), history([stay(T(11, 55), T(12, 10), shrine)]));
    samePlace(c, "u1", "u2");
    expect(together(c, "u1", "u2")).toBe(false);
    expect(logOf(c, "b1").id).toBe("boat");
  });

  // "Photos placed from their neighbours ... are never split or joined by it": the first step places
  // them before the history is read (open-questions.md, "Location history disagreeing with the photos").
  it("still places a photo from its neighbours when the history has a stay elsewhere at its time", () => {
    const c = trip(
      { log: log("lunch", T(11, 50), { placeId: hotel.id }), photos: [photo("l1", "lunch", T(11, 50), { coords: present(hotel) })] },
      row("row", ["u1", T(12)]),
      { log: log("tea", T(12, 30), { placeId: hotel.id }), photos: [photo("t1", "tea", T(12, 30), { coords: present(hotel) })] },
    );
    const placed = after(c, history([stay(T(11, 55), T(12, 5), lake)]));
    expect(logOf(placed, "u1").id).toBe("lunch");
    expect(photoOf(placed, "u1").estimated).toBe("neighbours");
  });

  it("puts photos at one spot five minutes apart into two logs when the user placed a log at another place between them", () => {
    const note = log("note", T(12, 2), { placeId: lakePlace.id, placeSetByUser: true, description: "Boat" });
    const c0 = tripWith([lakePlace], row("a", ["u1", T(12)]), row("b", ["u2", T(12, 5)]));
    const c = after({ ...c0, logs: [...c0.logs, note] }, history([stay(T(11, 55), T(12, 10), shrine)]));
    samePlace(c, "u1", "u2");
    expect(together(c, "u1", "u2")).toBe(false);
    expect(c.logs.find((l) => l.id === "note")).toEqual(note);
  });

  // "A stay is between two photos when it is where the user was, as placing reads it ...: where
  // stays overlap, the one that started last."
  it("reads two stays starting and ending together as placing does, whichever order the history lists them in", () => {
    for (const other of [lake, { lat: 35.2, lng: 135.75 }]) {
      const tied = [stay(T(12, 5), T(12, 15), shrine), stay(T(12, 5), T(12, 15), other)];
      for (const stays of [tied, [...tied].reverse()]) {
        const all = [stay(T(11, 50), T(12, 1), shrine), ...stays, stay(T(12, 19), T(12, 30), shrine)];
        // Where placing puts a photo taken while both stays hold.
        const probe = after(trip(row("p", ["probe", T(12, 10)])), history(all));
        const read = placeOf(probe, "probe");
        expect(read, "the probe has a place").toBeDefined();
        const readAsElsewhere = metersBetween(read ?? shrine, shrine) > 100;
        const c = after(trip(row("a", ["u1", T(12)]), row("b", ["u2", T(12, 20)])), history(all));
        expect(together(c, "u1", "u2"), `stay at ${String(other.lat)} read as elsewhere: ${String(readAsElsewhere)}`).toBe(!readAsElsewhere);
      }
    }
  });

  // "A stay that encloses both photos, lasting from at or before the earlier one's time to at or
  // after the later one's, is never elsewhere between them" (the user's decision, December 2026,
  // replacing one that counted the larger stay, which this describe once tested).
  describe("visits inside a larger stay", () => {
    // A park whose point is 300 m from the shop the photos were taken at, from 11:00 to 13:00.
    const park = stay(T(11), T(13), nearShrine(300));
    const shop = [stay(T(12), T(12, 5), shrine), stay(T(12, 15), T(12, 20), shrine)];
    const c = () => trip(row("a", ["u1", T(12, 2)]), row("b", ["u2", T(12, 17)]));

    it("keeps the shop visits either side of a gap covered only by the park in one log, the park enclosing both", () => {
      const placed = after(c(), history([park, ...shop]));
      expectAt(placed, "u1", shrine);
      samePlace(placed, "u1", "u2");
      expect(together(placed, "u1", "u2")).toBe(true);
    });

    it("keeps them in one log when another visit near the shop covers the gap", () => {
      const placed = after(c(), history([park, ...shop, stay(T(12, 5), T(12, 15), nearShrine(20))]));
      expect(together(placed, "u1", "u2")).toBe(true);
    });

    // The Forbidden City: Android's Timeline export nests short visits at one lawn inside the
    // large site's visit, whose point is far from the lawn; between them only the site holds.
    it("keeps three short visits at one spot inside a large site's visit, with gaps between them, in one log", () => {
      const site = stay(T(11), T(14), nearShrine(600));
      const lawn = [stay(T(12), T(12, 5), shrine), stay(T(12, 15), T(12, 20), shrine), stay(T(12, 35), T(12, 40), shrine)];
      const placed = after(trip(row("a", ["u1", T(12, 2)]), row("b", ["u2", T(12, 17)]), row("c", ["u3", T(12, 37)])), history([site, ...lawn]));
      expectAt(placed, "u1", shrine);
      expect(together(placed, "u1", "u2", "u3")).toBe(true);
      expect(placed.logs.filter((l) => placed.photos.some((p) => p.logId === l.id && p.estimated === "history"))).toHaveLength(1);
    });

    // "lasting ... to at or after the later one's"
    it("keeps them in one log when the larger stay ends at the later photo's time", () => {
      const placed = after(trip(row("a", ["u1", T(12, 2)]), row("b", ["u2", T(12, 20)])), history([stay(T(11), T(12, 20), nearShrine(300)), ...shop]));
      expectAt(placed, "u2", shrine);
      expect(together(placed, "u1", "u2")).toBe(true);
    });

    // "lasting from at or before the earlier one's time": at its start the larger stay is the one
    // that started last, so the earlier photo is one with its own coordinates, in a log at the shop.
    it("lets a visit join the log at its place when the larger stay starts at the time of the log's photo", () => {
      const placed = after(
        tripWith([teahouse], located("lunch", teahouse, T(12)), row("b", ["u2", T(12, 17)])),
        history([stay(T(12), T(13), nearShrine(300)), stay(T(12, 15), T(12, 20), shrine)]),
      );
      expect(placeOf(placed, "u2")?.id).toBe(teahouse.id);
      expect(logOf(placed, "u2").id).toBe("lunch");
    });

    it("still puts them into two logs when the larger stay encloses only the earlier photo", () => {
      // The park ends at 12:10, before the later photo; from then on the user was moving.
      const placed = after(c(), history([stay(T(11), T(12, 10), nearShrine(300)), ...shop]));
      samePlace(placed, "u1", "u2");
      expect(together(placed, "u1", "u2")).toBe(false);
    });

    it("still puts them into two logs when the larger stay encloses only the later photo", () => {
      const placed = after(c(), history([stay(T(12, 4), T(13), nearShrine(300)), ...shop]));
      samePlace(placed, "u1", "u2");
      expect(together(placed, "u1", "u2")).toBe(false);
    });

    // "... and 'a stay elsewhere starts a new log' still holds for real trips away": a short visit
    // to a hall more than a short walk away, strictly between the photos, encloses neither.
    it("still puts them into two logs when a short visit to a hall elsewhere inside the park comes between them", () => {
      const placed = after(c(), history([park, ...shop, stay(T(12, 8), T(12, 12), nearShrine(-150))]));
      samePlace(placed, "u1", "u2");
      expect(together(placed, "u1", "u2")).toBe(false);
    });

    // "... keeps a visit out of a log at its place across it, whether that log holds photos with
    // coordinates": inside the park all along, the visit joins the log.
    it("lets a visit inside the park join a log at its place whose photo with coordinates was taken inside the park too", () => {
      const placed = after(tripWith([teahouse], located("lunch", teahouse, T(11, 30)), row("a", ["u1", T(12, 2)])), history([park, ...shop.slice(0, 1)]));
      expect(placeOf(placed, "u1")?.id).toBe(teahouse.id);
      expect(logOf(placed, "u1").id).toBe("lunch");
    });
  });

  // "strictly between their times"
  it("keeps photos in one log when a stay elsewhere ends at the first photo's instant, or lies wholly before or after them", () => {
    const c = after(
      trip(row("a", ["u1", T(12)]), row("b", ["u2", T(12, 20)])),
      history([stay(T(11), T(11, 30), lake), stay(T(11, 50), T(12), lake), stay(T(12), T(12, 30), shrine), stay(T(12, 40), T(13), lake)]),
    );
    expectAt(c, "u1", shrine);
    expect(together(c, "u1", "u2")).toBe(true);
  });

  // "... and keeps a visit out of a log at its place across it, whether that log holds photos with
  // coordinates or photos this import just placed."
  describe("joining a log at the place", () => {
    it("starts a log of its own when a stay elsewhere lies between the log's photo with coordinates and the visit", () => {
      const c = after(tripWith([teahouse], located("lunch", teahouse, T(11, 30)), row("a", ["u1", T(12)])), history([stay(T(11, 40), T(11, 50), lake), stay(T(11, 55), T(12, 10), shrine)]));
      expect(placeOf(c, "u1")?.id).toBe(teahouse.id);
      expect(logOf(c, "u1").id).not.toBe("lunch");
    });

    it("joins the log when one of its photos with coordinates was taken after the stay elsewhere and before the visit", () => {
      const c = after(tripWith([teahouse], located("lunch", teahouse, T(11, 30), T(11, 52)), row("a", ["u1", T(12)])), history([stay(T(11, 40), T(11, 50), lake), stay(T(11, 55), T(12, 10), shrine)]));
      expect(logOf(c, "u1").id).toBe("lunch");
    });

    it("starts a log of its own when a stay elsewhere covers the log's last photo and runs on into the time before the visit", () => {
      const c = after(tripWith([teahouse], located("lunch", teahouse, T(11, 30), T(11, 52)), row("a", ["u1", T(12)])), history([stay(T(11, 45), T(11, 56), lake), stay(T(11, 58), T(12, 10), shrine)]));
      expect(placeOf(c, "u1")?.id).toBe(teahouse.id);
      expect(logOf(c, "u1").id).not.toBe("lunch");
    });

    it("lets the later part of a visit ended by a stay elsewhere join a later log at the place, and not the earlier part", () => {
      const c = after(
        tripWith([teahouse], row("a", ["u1", T(12)]), row("b", ["u2", T(12, 15)]), located("tea", teahouse, T(12, 30))),
        history([stay(T(11, 55), T(12, 5), shrine), stay(T(12, 7), T(12, 10), lake), stay(T(12, 12), T(12, 20), shrine)]),
      );
      expect(logOf(c, "u2").id).toBe("tea");
      expect(placeOf(c, "u1")?.id).toBe(teahouse.id);
      expect(logOf(c, "u1").id).not.toBe("tea");
    });

    it("keeps a visit hours later the same day out of the log the import just started at the place across a stay elsewhere", () => {
      const c = after(
        trip(row("a", ["u1", T(12)]), row("b", ["u2", T(16)])),
        history([stay(T(11, 55), T(12, 5), shrine), stay(T(13), T(15), lake), stay(T(15, 55), T(16, 5), shrine)]),
      );
      samePlace(c, "u1", "u2");
      expect(together(c, "u1", "u2")).toBe(false);
    });
  });

  // "A stay vouches for nothing: it places no photo, ends no row of photos with no place, and is
  // not shown or kept. ... logs already in the trip are never split or joined by it."
  it("leaves photos the history cannot place in one row on either side of a stay elsewhere", () => {
    // The stay's start and end are positions on one side only of each photo.
    const c = after(trip(row("row", ["u1", T(12)], ["u2", T(12, 4)])), history([stay(T(12, 1), T(12, 3), lake)]));
    expectUnplaced(c, "u1");
    expectUnplaced(c, "u2");
    expect(together(c, "u1", "u2")).toBe(true);
  });

  it("never splits a log already in the trip across a stay elsewhere", () => {
    const c = after(tripWith([teahouse], located("tea", teahouse, T(12), T(12, 20)), row("a", ["u1", T(15)])), history([stay(T(12, 5), T(12, 10), lake), stay(T(14, 55), T(15, 5), lake)]));
    expect(together(c, "tea-0", "tea-1")).toBe(true);
    expect(logOf(c, "tea-0").id).toBe("tea");
  });

  it("keeps nothing of a stay elsewhere in the trip", () => {
    const away = { lat: 35.4321, lng: 135.9876 };
    const before = twoAtShrine();
    const result = run(before, history([...shrineStays, stay(T(12, 5), T(12, 10), away)]));
    expect(together(result.contents, "u1", "u2")).toBe(false);
    expect(Object.keys(result.contents).sort()).toEqual(["logs", "photos", "places", "trip"]);
    const text = JSON.stringify(result.contents);
    expect(text).not.toContain("35.4321");
    expect(text).not.toContain("135.9876");
    // Only the shrine's place is new: the stay elsewhere makes none.
    expect(placesMadeBy(before, result.contents)).toHaveLength(1);
  });
});

// location-history.md, "What the app does": "A photo placed from a point while moving (between
// recorded positions, not inside a stay) keeps its own point: it never goes to an existing place
// within a short walk" (the user's decision, December 2026), with its sub-bullets.
describe("placeFromHistory: a photo placed while moving keeps its own point", () => {
  /** A spot `meters` north of the shrine, far from the hotel. */
  const nearShrine = (meters: number) => ({ lat: shrine.lat + meters / 111_195, lng: shrine.lng });
  /** A teahouse already in the trip, at the shrine. */
  const teahouse: Place = { id: "teahouse" as PlaceId, tripId, ...shrine, name: "Teahouse", source: "search" };
  const tripWith = (places: Place[], ...items: { log: Log; photos: Photo[] }[]): TripContents => ({ ...trip(...items), places: [hotel, ...places] });
  /** Positions either side of `instant`, both at `p`: a photo at `instant` is placed at `p` while moving. */
  const passing = (instant: number, p: { lat: number; lng: number }) => [point(instant - 2 * MINUTE, p), point(instant + 2 * MINUTE, p)];
  const expectUniquePlaceIds = (c: TripContents) => {
    expect(new Set(c.places.map((p) => p.id)).size, "place ids are unique").toBe(c.places.length);
  };

  it("puts a photo placed while walking past a place of the trip, within a short walk of it, at a new place at its own point", () => {
    // Walking north past the hotel at 30 m a minute: at 11:58 the walk is 60 m south of it.
    const before = trip(row("row", ["u1", T(11, 58)]));
    const result = run(before, history([], [point(T(11, 50), north(-300)), point(T(12, 10), north(300))]));
    const c = result.contents;
    expectAt(c, "u1", north(-60));
    const place = placeOf(c, "u1");
    expect(place?.id).not.toBe(hotel.id);
    // "at a new place ..., marked as inferred and named only by offer, as any new place is"
    expect(place).toMatchObject({ source: "inferred", tripId });
    expect(place?.name).toBeUndefined();
    expect(placesMadeBy(before, c).map((p) => p.id)).toEqual([place?.id]);
    expect(logOf(c, "u1").id).not.toBe(morning.id);
    expect(photoOf(c, "u1").estimated).toBe("history");
    expect(result.summary.fromHistory).toBe(1);
  });

  // "Such photos close together in place and time still form one visit, by the visit rules above,
  // and one log, at a new place at the visit's first point"
  it("puts photos placed while moving close together in place and time into one log at a new place at the first one's point", () => {
    // 10 m a minute, from 70 m north of the hotel: 70 m, 100 m and 130 m, each within a visit's step of the one before.
    const c = after(trip(row("a", ["u1", T(12)], ["u2", T(12, 3)]), row("b", ["u3", T(12, 6)])), history([], [point(T(11, 53), north(0)), point(T(12, 10), north(170))]));
    expect(together(c, "u1", "u2", "u3")).toBe(true);
    expectAt(c, "u1", north(70));
    expect(placeOf(c, "u1")?.id).not.toBe(hotel.id);
    expect(c.places.filter((p) => p.source === "inferred")).toHaveLength(1);
    expect(logOf(c, "u1").time.instant).toBe(T(12));
  });

  // "A place made from a point while moving is never one another visit placed while moving goes to."
  it("gives visits placed while moving 70 m apart, more than a visit's step but within a short walk, a place and a log each", () => {
    const c = after(trip(row("a", ["u1", T(12)]), row("b", ["u2", T(12, 6)])), history([], [...passing(T(12), shrine), ...passing(T(12, 6), nearShrine(70))]));
    expectAt(c, "u1", shrine);
    expectAt(c, "u2", nearShrine(70));
    expect(placeOf(c, "u1")?.id).not.toBe(placeOf(c, "u2")?.id);
    expect(together(c, "u1", "u2")).toBe(false);
    expectUniquePlaceIds(c);
  });

  it("never puts a photo placed while moving at a place a stay of the same import made", () => {
    const c = after(trip(row("a", ["u1", T(12)]), row("b", ["u2", T(13)])), history([stay(T(11, 50), T(12, 10), shrine)], passing(T(13), nearShrine(40))));
    expectAt(c, "u1", shrine);
    expectAt(c, "u2", nearShrine(40));
    expect(placeOf(c, "u1")?.id).not.toBe(placeOf(c, "u2")?.id);
  });

  // "Stays are unchanged": a photo inside a stay still goes to a place within a short walk.
  it("still puts a photo placed from a stay within a short walk of a place of the trip at that place, beside one placed while moving that does not", () => {
    const c = after(trip(row("a", ["stayed", T(12)]), row("b", ["moving", T(15)])), history([stay(T(11, 50), T(12, 10), north(60))], passing(T(15), north(60))));
    expect(placeOf(c, "stayed")?.id).toBe(hotel.id);
    expect(placeOf(c, "moving")?.id).not.toBe(hotel.id);
    expectAt(c, "moving", north(60));
  });

  // "A visit holding a photo placed from a stay is placed as a stay's: it goes to a place within a
  // short walk, among the trip's places and all the ones this import made, that one included."
  it("places a visit of a photo from a stay and one placed while moving 15 m on as a stay's, at a place of the trip within a short walk", () => {
    // The stay at 60 m north of the hotel ends at 12:00; moving on to 90 m by 12:04, at 12:02 the walk is at 75 m.
    const c = after(trip(row("a", ["stayed", T(11, 58)]), row("b", ["moving", T(12, 2)])), history([stay(T(11, 50), T(12), north(60))], [point(T(12, 4), north(90))]));
    expect(together(c, "stayed", "moving")).toBe(true);
    expect(placeOf(c, "moving")?.id).toBe(hotel.id);
  });

  // "A visit placed from a stay still goes to a place within a short walk, among the trip's places
  // and all the ones this import made, that one included, so a stay right where a walk stopped
  // shares its place rather than making a second one at the same point."
  it("puts a visit placed from a stay at a place made from a point while moving within a short walk of it", () => {
    const c = after(trip(row("a", ["moving", T(12)]), row("b", ["stayed", T(13)])), history([stay(T(12, 50), T(13, 10), nearShrine(40))], passing(T(12), shrine)));
    expectAt(c, "moving", shrine);
    expect(placeOf(c, "stayed")?.id).toBe(placeOf(c, "moving")?.id);
    expectUniquePlaceIds(c);
  });

  // "A stay is elsewhere when a photo at its point would go to another place or to a new one ...
  // among the places the trip has and this import made": a place made from a point while moving
  // counts there as any place, since a photo at a stay's point is placed as a stay's.
  it("puts photos into two logs across a stay 80 m from their place but nearer a place made from a point while moving", () => {
    // An hour earlier, a photo placed while moving 110 m north of the shrine makes a place there,
    // 30 m from the stay between the later photos.
    const c = after(
      trip(row("early", ["u0", T(11)]), row("a", ["u1", T(12)]), row("b", ["u2", T(12, 15)])),
      history([stay(T(11, 55), T(12, 2), shrine), stay(T(12, 5), T(12, 10), nearShrine(80)), stay(T(12, 13), T(12, 20), shrine)], passing(T(11), nearShrine(110))),
    );
    expectAt(c, "u0", nearShrine(110));
    expect(placeOf(c, "u0")?.id).not.toBe(placeOf(c, "u1")?.id);
    expect(placeOf(c, "u2")?.id).toBe(placeOf(c, "u1")?.id);
    expect(together(c, "u1", "u2")).toBe(false);
  });

  // "The parts of an ended visit are visits like any other" (the added decision: a part wholly of
  // photos placed while moving keeps its own point).
  describe("the parts of a visit ended by a stay elsewhere", () => {
    // From 12:02 to 12:03 the user stayed at the lake, 9 km away; the photos either side are 20 m apart.
    const lakeStay = stay(T(12, 2), T(12, 3), lake);

    it("gives each part of a visit wholly placed while moving a place of its own at its point, with unique ids", () => {
      const before = trip(row("a", ["u1", T(11, 59)]), row("b", ["u2", T(12, 6)]));
      const c = after(before, history([lakeStay], [point(T(11, 58), shrine), point(T(12), shrine), point(T(12, 5), nearShrine(20)), point(T(12, 7), nearShrine(20))]));
      expectAt(c, "u1", shrine);
      expectAt(c, "u2", nearShrine(20));
      expect(placeOf(c, "u1")?.id).not.toBe(placeOf(c, "u2")?.id);
      expect(together(c, "u1", "u2")).toBe(false);
      expectUniquePlaceIds(c);
      expect(placesMadeBy(before, c)).toHaveLength(2);
    });

    it("keeps a part wholly placed while moving at its own point, though the part from a stay goes to a place of the trip", () => {
      const c = after(
        tripWith([teahouse], row("a", ["u1", T(11, 59)]), row("b", ["u2", T(12, 6)])),
        history([stay(T(11, 55), T(12), shrine), lakeStay], [point(T(12, 5), nearShrine(20)), point(T(12, 7), nearShrine(20))]),
      );
      expect(placeOf(c, "u1")?.id).toBe(teahouse.id);
      expect(placeOf(c, "u2")?.id).not.toBe(teahouse.id);
      expectAt(c, "u2", nearShrine(20));
      expectUniquePlaceIds(c);
    });
  });

  // "a stay's start and end count as inside it": a photo at either is placed from the stay; one a
  // moment outside it, between the stay and a recorded position, is placed while moving.
  describe("at a stay's start and end", () => {
    const atHotel = stay(T(12), T(12, 10), north(60));
    const positions = [point(T(11, 50), north(60)), point(T(12, 20), north(60))];
    const placedAlone = (instant: number) => after(trip(row("row", ["u1", instant])), history([atHotel], positions));

    it("places a photo taken at a stay's start or end as a stay's, at a place of the trip within a short walk", () => {
      expect(placeOf(placedAlone(T(12)), "u1")?.id).toBe(hotel.id);
      expect(placeOf(placedAlone(T(12, 10)), "u1")?.id).toBe(hotel.id);
    });

    it("places a photo taken a second before a stay starts or after it ends at its own point", () => {
      for (const instant of [T(11, 59, 59), T(12, 10, 1)]) {
        const c = placedAlone(instant);
        expect(placeOf(c, "u1")?.id, new Date(instant).toISOString()).not.toBe(hotel.id);
        expectAt(c, "u1", north(60));
      }
    });
  });

  // photo-import.md, "One log per visit": coming back after going somewhere else is a new log. A
  // place made from a point while moving is another place.
  it("puts photos at a place of the trip before and after a photo placed while walking 55 m away, within a short walk of it, into two logs there", () => {
    const c = after(
      trip(row("a", ["u1", T(12, 5)]), row("b", ["u2", T(12, 15)]), row("c", ["u3", T(12, 30)])),
      // At 40 m north of the hotel until 12:10, out to 150 m by 12:20, back at 40 m from 12:25: at
      // 12:15 the walk is at 95 m, within a short walk of the hotel and more than a visit's step from both stays.
      history([stay(T(12), T(12, 10), north(40)), stay(T(12, 25), T(12, 35), north(40))], [point(T(12, 20), north(150))]),
    );
    expect(placeOf(c, "u1")?.id).toBe(hotel.id);
    expect(placeOf(c, "u3")?.id).toBe(hotel.id);
    expectAt(c, "u2", north(95));
    expect(placeOf(c, "u2")?.id).not.toBe(hotel.id);
    expect(together(c, "u1", "u3")).toBe(false);
  });

  // "photos and logs already in a trip are never moved by it"
  it("leaves a photo an earlier history import put at a place of the trip where it is", () => {
    const c = trip({ log: log("earlier", T(12), { placeId: hotel.id }), photos: [photo("u1", "earlier", T(12), { estimated: "history" })] });
    const result = run(c, history([], passing(T(12), north(60))));
    expect(result.contents).toEqual(c);
    expect(result.summary.nothingToPlace).toBe(true);
  });
});

describe("placeFromHistory properties", () => {
  // A day of photos without coordinates in rows, and a history of stays and points around them.
  const minute = fc.integer({ min: 0, max: 11 * 60 });
  const spot = fc.record({ lat: fc.double({ min: 34.9, max: 35.1, noNaN: true }), lng: fc.double({ min: 135.6, max: 135.9, noNaN: true }) });
  const photos = fc.uniqueArray(minute, { minLength: 1, maxLength: 8 }).map((minutes) => minutes.sort((a, b) => a - b).map((m, i) => [`u${String(i)}`, T(9, 30) + m * MINUTE] as [string, number]));
  const stays = fc.array(
    fc.tuple(minute, fc.integer({ min: 0, max: 90 }), spot).map(([m, length, p]) => stay(T(9, 30) + m * MINUTE, T(9, 30) + (m + length) * MINUTE, p)),
    { maxLength: 4 },
  );
  const points = fc.array(fc.tuple(fc.integer({ min: -60, max: 12 * 60 }), spot).map(([m, p]) => point(T(9, 30) + m * MINUTE, p)), { maxLength: 12 });
  const tripOf = (ps: [string, number][]) => trip(...ps.map(([id, instant]) => row(`row-${id}`, [id, instant])));

  // "importing twice changes nothing": the same file can be imported again.
  it("changes nothing when the same history is imported again", () => {
    fc.assert(
      fc.property(photos, stays, points, (ps, ss, pts) => {
        const h = history(ss, pts);
        const once = after(tripOf(ps), h);
        expect(after(once, h, NOW + 1)).toEqual(once);
      }),
    );
  });

  it("gives the same result whatever order the history lists its stays and points in", () => {
    fc.assert(
      fc.property(
        photos,
        stays.chain((ss) => fc.tuple(fc.constant(ss), fc.shuffledSubarray(ss, { minLength: ss.length }))),
        points.chain((pts) => fc.tuple(fc.constant(pts), fc.shuffledSubarray(pts, { minLength: pts.length }))),
        (ps, [ss, ssShuffled], [pts, ptsShuffled]) => {
          const c = tripOf(ps);
          expect(run(c, history(ssShuffled, ptsShuffled))).toEqual(run(c, history(ss, pts)));
        },
      ),
    );
  });

  // location-history.md, "What the app does": stays elsewhere end visits by where the user was at
  // each moment, which depends on neither the order the history lists its stays in nor the order
  // the trip holds its photos in. Spots a few hundred metres around the shrine, so stays are
  // often a short walk from one another and often elsewhere.
  it("gives the same logs and places whatever order the history lists its stays in and the trip holds its photos in", () => {
    const nearby = fc.record({ north: fc.integer({ min: -4, max: 4 }), east: fc.integer({ min: -4, max: 4 }) }).map(({ north: n, east: e }) => ({
      lat: shrine.lat + (n * 40) / 111_195,
      lng: shrine.lng + (e * 40) / 91_000,
    }));
    const closeStays = fc.array(
      fc.tuple(fc.integer({ min: 0, max: 120 }), fc.integer({ min: 0, max: 30 }), nearby).map(([m, length, p]) => stay(T(11) + m * MINUTE, T(11) + (m + length) * MINUTE, p)),
      { maxLength: 8 },
    );
    const closePhotos = fc.uniqueArray(fc.integer({ min: 0, max: 120 }), { minLength: 1, maxLength: 8 }).map((minutes) => minutes.map((m, i) => [`u${String(i)}`, T(11) + m * MINUTE] as [string, number]));
    /** Which photos share a log, where each is placed, and how: what a user sees, without the identifiers made up. */
    const shape = (c: TripContents) =>
      [...c.photos]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((p) => {
          const place = placeOf(c, p.id);
          const with_ = c.photos.filter((q) => q.logId === p.logId).map((q) => q.id).sort();
          return { id: p.id, estimated: p.estimated, at: place && [place.lat, place.lng], with: with_, logTime: logOf(c, p.id).time.instant };
        });
    fc.assert(
      fc.property(
        closePhotos.chain((ps) => fc.tuple(fc.constant(ps), fc.shuffledSubarray(ps, { minLength: ps.length }))),
        closeStays.chain((ss) => fc.tuple(fc.constant(ss), fc.shuffledSubarray(ss, { minLength: ss.length }))),
        ([ps, psShuffled], [ss, ssShuffled]) => {
          const ordered = tripOf([...ps].sort((a, b) => a[1] - b[1]));
          const shuffled = tripOf(psShuffled);
          const once = run(ordered, history(ss));
          const again = run(shuffled, history(ssShuffled));
          expect(shape(again.contents)).toEqual(shape(once.contents));
          expect(again.summary).toEqual(once.summary);
        },
      ),
    );
  });

  // principles.md: a photo is never dropped or silently placed. concepts.md, "Invariants": every
  // photo is in a log of the trip, a log's time is its earliest photo's.
  it("keeps every photo, in a log of the trip at its earliest photo's time, placed only with a mark", () => {
    fc.assert(
      fc.property(photos, stays, points, (ps, ss, pts) => {
        const before = tripOf(ps);
        const result = run(before, history(ss, pts));
        const c = result.contents;
        expect(c.photos.map((p) => p.id).sort()).toEqual(before.photos.map((p) => p.id).sort());
        for (const l of c.logs) {
          const own = c.photos.filter((p) => p.logId === l.id);
          if (own.length > 0) expect(l.time.instant).toBe(Math.min(...own.map((p) => p.time.instant)));
        }
        for (const [id] of ps) {
          const placed = logOf(c, id).placeId !== undefined;
          expect(photoOf(c, id).estimated === undefined).toBe(!placed);
          if (!placed) expect(logOf(c, id).todo).toContain("no-place");
        }
        const placedCount = ps.filter(([id]) => logOf(c, id).placeId !== undefined).length;
        expect(result.summary.fromHistory + result.summary.estimated).toBe(placedCount);
        expect(result.summary.stillUnplaced).toBe(ps.length - placedCount);
        expect(c.logs.every((l) => l.id === morning.id || l.id === evening.id || c.photos.some((p) => p.logId === l.id))).toBe(true);
      }),
    );
  });

  // location-history.md, "What the app does": a photo placed from a point while moving "never goes
  // to an existing place within a short walk", and "A place made from a point while moving is never
  // one another visit placed while moving goes to". Recorded positions alone, as a GPX track holds,
  // place every photo while moving.
  it("never puts a photo placed from recorded positions alone at a place of the trip, nor two visits at one such place", () => {
    const aroundHotel = fc.record({ n: fc.integer({ min: -300, max: 300 }), e: fc.integer({ min: -300, max: 300 }) }).map(({ n, e }) => ({ lat: hotel.lat + n / 111_195, lng: hotel.lng + e / 91_000 }));
    const track = fc.array(fc.tuple(fc.integer({ min: 0, max: 4 * 60 }), aroundHotel).map(([m, p]) => point(T(11) + m * MINUTE, p)), { minLength: 2, maxLength: 12 });
    const walkPhotos = fc.uniqueArray(fc.integer({ min: 0, max: 4 * 60 }), { minLength: 1, maxLength: 8 }).map((minutes) => minutes.map((m, i) => [`u${String(i)}`, T(11) + m * MINUTE] as [string, number]));
    fc.assert(
      fc.property(walkPhotos, track, (ps, pts) => {
        const c = after(tripOf(ps), history([], pts));
        const fromHistory = ps.map(([id]) => id).filter((id) => photoOf(c, id).estimated === "history");
        for (const id of fromHistory) {
          expect(placeOf(c, id)?.id, `photo ${id}`).not.toBe(hotel.id);
          expect(placeOf(c, id)?.source).toBe("inferred");
        }
        // Each such place holds the photos of one log only.
        for (const place of c.places.filter((p) => p.id !== hotel.id)) {
          expect(c.logs.filter((l) => l.placeId === place.id), `logs at ${place.id}`).toHaveLength(1);
        }
      }),
    );
  });

  it("makes places with unique ids, whatever the history holds", () => {
    fc.assert(
      fc.property(photos, stays, points, (ps, ss, pts) => {
        const c = after(tripOf(ps), history(ss, pts));
        expect(new Set(c.places.map((p) => p.id)).size).toBe(c.places.length);
      }),
    );
  });
});
