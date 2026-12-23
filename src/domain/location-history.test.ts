import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { correctClock, placeFromHistory, type HistoryPoint, type HistoryStay, type LocationHistory, type Log, type LogId, type Photo, type PhotoId, type Place, type PlaceId, type TripContents, type TripId, type Zone } from "./index";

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
//     fromStay: PlaceId[];   // new places made from stays, to be named from points of interest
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
    expect(result.fromStay).toEqual([]);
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

  // "New places made from a stay are named from points of interest ...; a new place made from a
  // point while moving is not looked up"
  it("tells the new places made from stays, to be named, from those made from points while moving", () => {
    const result = run(
      trip(row("a", ["u1", T(12)]), row("b", ["u2", T(16)])),
      history([stay(T(11), T(13), shrine)], [point(T(15, 50), lake), point(T(16, 10), lake)]),
    );
    const fromStay = placeOf(result.contents, "u1")?.id;
    const fromPoint = placeOf(result.contents, "u2")?.id;
    expect(fromStay).toBeDefined();
    expect(fromPoint).toBeDefined();
    expect(result.fromStay).toEqual([fromStay]);
  });

  it("names no place it reused as made from a stay", () => {
    const result = run(trip(row("row", ["u1", T(14)])), history([stay(T(13), T(15), north(60))]));
    expect(result.fromStay).toEqual([]);
  });

  // "Photos placed close together in place and time form a visit, as photos with coordinates do."
  it("puts photos placed close together in place and time into one log", () => {
    const c = after(trip(row("a", ["u1", T(12)], ["u2", T(12, 3)]), row("b", ["u3", T(12, 25)])), history([stay(T(11), T(13), shrine)]));
    expect(together(c, "u1", "u2", "u3")).toBe(true);
    expect(c.places.filter((p) => p.source === "inferred")).toHaveLength(1);
    expect(logOf(c, "u1").time.instant).toBe(T(12));
  });

  // A walk recorded as positions, as a phone records one: photos a minute apart get points more
  // than a visit's step apart but within a short walk of one another, so they are two visits at
  // one place, and the later joins the log the earlier just started.
  it("puts photos placed a minute apart while walking at one place into one log", () => {
    const walk = (meters: number) => ({ lat: shrine.lat + meters / 111_195, lng: shrine.lng });
    const c = after(
      // 60 m a minute: u1 at 360 m, u2 at 420 m, u3 at 450 m.
      trip(row("a", ["u1", T(13, 26)]), row("b", ["u2", T(13, 27)], ["u3", T(13, 27, 30)])),
      history([], [point(T(13, 20), walk(0)), point(T(13, 30), walk(600))]),
    );
    expect(together(c, "u1", "u2", "u3")).toBe(true);
    expect(c.places.filter((p) => p.source === "inferred")).toHaveLength(1);
    expect(logOf(c, "u1").time.instant).toBe(T(13, 26));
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
});
