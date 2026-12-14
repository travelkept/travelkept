import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importPhotos, type PhotoReading, type TripContents } from "./import";
import { FRAME_ACROSS_METERS, importFrame } from "./import-frame";
import { placeFromHistory, type LocationHistory } from "./location-history";
import type { Log, LogId, Photo, PhotoId, Place, PlaceId, TripId } from "./model";
import { instantFromWallClock, type Zone } from "./time";

// What the map frames when an import's summary opens: spec/features/photo-import.md, "After
// import" ("The map shows the import"); the first log in the frame becomes current
// (spec/features/timeline.md, "Following the map"). What a user sees of it is in
// tests/e2e/both-import-frame.spec.ts. Trips are built through importPhotos, so the frame is read
// from what an import really leaves, and compared by places and logs, never by made-up identifiers.

const plus9: Zone = { kind: "offset", minutes: 540 };
const plus12: Zone = { kind: "offset", minutes: 720 };
const minus10: Zone = { kind: "offset", minutes: -600 };
const tripId = "trip-1" as TripId;
const empty: TripContents = { trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } }, places: [], logs: [], photos: [] };
const NOW = 1_000;

// Nara Park and Todai-ji about 600 m apart; Tokyo about 370 km away; Sapporo about 1,100 km.
const nara = { kind: "present", lat: 34.685, lng: 135.843 } as const;
const todaiji = { kind: "present", lat: 34.689, lng: 135.8398 } as const;
const tokyo = { kind: "present", lat: 35.6586, lng: 139.7454 } as const;
const sapporo = { kind: "present", lat: 43.0618, lng: 141.3545 } as const;
const absent = { kind: "absent" } as const;

const at = (hour: number, minute = 0, day = 1) => ({ year: 2026, month: 10, day, hour, minute, second: 0 });

function photo(hash: string, overrides: Partial<PhotoReading> = {}): PhotoReading {
  return { contentHash: hash, capturedAt: at(12), offset: plus9, coords: nara, modifiedAt: Date.UTC(2026, 10, 1), ...overrides };
}

/** An import of `readings` into `before`, and the frame it gives. */
function frameOf(before: TripContents, readings: PhotoReading[]) {
  const result = importPhotos(before, readings, NOW);
  return { after: result.contents, frame: importFrame(before, result.contents, result.newPhotoIds), result };
}

const imported = (before: TripContents, readings: PhotoReading[]) => importPhotos(before, readings, NOW).contents;

function logOf(c: TripContents, hash: string): Log {
  const id = c.photos.find((p) => p.contentHash === hash)?.logId;
  const log = c.logs.find((l) => l.id === id);
  if (!log) throw new Error(`no log for photo ${hash}`);
  return log;
}
function placeOf(c: TripContents, hash: string): PlaceId {
  const id = logOf(c, hash).placeId;
  if (!id) throw new Error(`photo ${hash} is in a log without a place`);
  return id;
}

// ---- a trip built by hand, for logs and photos already in it

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: nara.lat, lng: nara.lng, name: "Hotel", source: "search" };
const instantAt = (hour: number, minute = 0) => instantFromWallClock(at(hour, minute), plus9);
function existingLog(id: string, hour: number, minute: number, placeId?: PlaceId): Log {
  return { id: id as LogId, tripId, time: { instant: instantAt(hour, minute), zone: plus9, zoneSource: "metadata" }, createdAt: 0, ...(placeId ? { placeId } : {}) };
}
function existingPhoto(log: Log, coords: Photo["coords"]): Photo {
  return { id: `photo-${log.id}` as PhotoId, tripId, logId: log.id, contentHash: `existing-${log.id}`, time: log.time, timeSource: "metadata", coords };
}

describe("importFrame", () => {
  it("frames nothing for an import that placed nothing: every photo left to place", () => {
    const { frame, after } = frameOf(empty, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(18), coords: absent })]);
    expect(after.logs.every((l) => l.placeId === undefined)).toBe(true);
    expect(frame).toBeUndefined();
  });

  it("frames nothing for an import of only photos already in the trip, even ones far away", () => {
    const before = imported(empty, [photo("far", { capturedAt: at(9), coords: sapporo }), photo("near", { capturedAt: at(15) })]);
    expect(frameOf(before, [photo("far", { capturedAt: at(9), coords: sapporo }), photo("near", { capturedAt: at(15) })]).frame).toBeUndefined();
  });

  it("frames nothing when nothing was read", () => {
    const before = imported(empty, [photo("a")]);
    expect(frameOf(before, []).frame).toBeUndefined();
  });

  it("frames every place the import placed photos at when they are close together, from the earliest log", () => {
    const { frame, after } = frameOf(empty, [photo("b", { capturedAt: at(12), coords: todaiji }), photo("a", { capturedAt: at(10) })]);
    expect(frame).toEqual({ places: [placeOf(after, "a"), placeOf(after, "b")], log: logOf(after, "a").id });
  });

  it("names a place once, in the order the trip first reaches it, however often the import comes back to it", () => {
    const { frame, after } = frameOf(empty, [photo("a", { capturedAt: at(9) }), photo("b", { capturedAt: at(12), coords: todaiji }), photo("c", { capturedAt: at(20) })]);
    expect(logOf(after, "c").id).not.toBe(logOf(after, "a").id);
    expect(frame).toEqual({ places: [placeOf(after, "a"), placeOf(after, "b")], log: logOf(after, "a").id });
  });

  it("frames only the first day's places when the import spans more than 100 km", () => {
    const { frame, after } = frameOf(empty, [
      photo("a", { capturedAt: at(10, 0, 1) }),
      photo("b", { capturedAt: at(12, 0, 1), coords: todaiji }),
      photo("c", { capturedAt: at(10, 0, 2), coords: tokyo }),
    ]);
    expect(frame).toEqual({ places: [placeOf(after, "a"), placeOf(after, "b")], log: logOf(after, "a").id });
  });

  it("frames the whole first day even when that day alone is more than 100 km across", () => {
    const { frame, after } = frameOf(empty, [
      photo("a", { capturedAt: at(9, 0, 1) }),
      photo("b", { capturedAt: at(18, 0, 1), coords: tokyo }),
      photo("c", { capturedAt: at(10, 0, 2), coords: sapporo }),
    ]);
    expect(frame).toEqual({ places: [placeOf(after, "a"), placeOf(after, "b")], log: logOf(after, "a").id });
  });

  it("skips a first day holding only photos left to place, framing the next day with a placed one", () => {
    const { frame, after } = frameOf(empty, [
      photo("u", { capturedAt: at(15, 0, 1), coords: absent }),
      photo("a", { capturedAt: at(10, 0, 2) }),
      photo("b", { capturedAt: at(10, 0, 3), coords: tokyo }),
    ]);
    expect(logOf(after, "u").placeId).toBeUndefined();
    expect(frame).toEqual({ places: [placeOf(after, "a")], log: logOf(after, "a").id });
  });

  it("measures 100 km corner to corner across the box around the places", () => {
    // Two places due north of each other, 0.9 degrees of latitude (about 100.08 km) apart, and two
    // 0.8 degrees (about 89 km) apart: one is over the limit, the other within it.
    const north = (deg: number) => ({ kind: "present", lat: 34 + deg, lng: 135.8 }) as const;
    const wide = frameOf(empty, [photo("a", { capturedAt: at(10, 0, 1), coords: north(0) }), photo("b", { capturedAt: at(10, 0, 2), coords: north(0.9) })]);
    expect(wide.frame?.places).toEqual([placeOf(wide.after, "a")]);
    const narrow = frameOf(empty, [photo("a", { capturedAt: at(10, 0, 1), coords: north(0) }), photo("b", { capturedAt: at(10, 0, 2), coords: north(0.8) })]);
    expect(narrow.frame?.places).toEqual([placeOf(narrow.after, "a"), placeOf(narrow.after, "b")]);
    expect(FRAME_ACROSS_METERS).toBe(100_000);
  });

  it("counts a log in the trip that a new photo joined by estimate, at a place already in the trip", () => {
    const morning = existingLog("before", 10, 0, hotel.id);
    const before: TripContents = { ...empty, places: [hotel], logs: [morning], photos: [existingPhoto(morning, nara)] };
    const { frame, after } = frameOf(before, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
    expect(logOf(after, "b").id).toBe("before");
    expect(after.photos.find((p) => p.contentHash === "b")?.estimated).toBe("neighbours");
    // c's own log is at the hotel too, but later: the frame starts from the log b joined.
    expect(frame).toEqual({ places: [hotel.id], log: "before" });
  });

  it("counts a log that gained a photo an earlier import had left to place", () => {
    const first = existingLog("first", 10, 0, hotel.id);
    const left = existingLog("left", 10, 20);
    const last = existingLog("last", 10, 40, hotel.id);
    const before: TripContents = {
      ...empty,
      places: [hotel],
      logs: [first, { ...left, todo: ["no-place"] }, last],
      photos: [existingPhoto(first, nara), existingPhoto(left, absent), existingPhoto(last, nara)],
    };
    const { frame, after, result } = frameOf(before, [photo("t", { capturedAt: at(15), coords: todaiji })]);
    expect(result.summary.estimatedEarlier).toBe(1);
    expect(after.photos.find((p) => p.contentHash === "existing-left")?.logId).toBe("first");
    expect(frame).toEqual({ places: [hotel.id, placeOf(after, "t")], log: "first" });
  });

  it("leaves out the places of logs the import did not touch, even a duplicate's far away", () => {
    const before = imported(empty, [photo("far", { capturedAt: at(9, 0, 1), coords: sapporo }), photo("old", { capturedAt: at(9, 0, 2), coords: tokyo })]);
    const { frame, after } = frameOf(before, [photo("far", { capturedAt: at(9, 0, 1), coords: sapporo }), photo("a", { capturedAt: at(10, 0, 3) })]);
    expect(frame).toEqual({ places: [placeOf(after, "a")], log: logOf(after, "a").id });
  });

  it("frames from the earliest log in time, not the first in the trip's records", () => {
    // The hotel's log is in the trip already, so it comes first in the records though it is later.
    const evening = existingLog("evening", 18, 0, hotel.id);
    const before: TripContents = { ...empty, places: [hotel], logs: [evening], photos: [existingPhoto(evening, nara)] };
    const { frame, after } = frameOf(before, [photo("a", { capturedAt: at(10), coords: todaiji }), photo("b", { capturedAt: at(18, 10) })]);
    expect(logOf(after, "b").id).toBe("evening");
    expect(frame).toEqual({ places: [placeOf(after, "a"), hotel.id], log: logOf(after, "a").id });
  });

  // timeline.md, "Days": a log reached across the date line eastward stays in the day it is lived
  // in, marked "-1", so the import's first day is the timeline's, not the log's own date.
  it("keeps a log marked -1 across the date line in the first day, as the timeline groups it", () => {
    const { frame, after } = frameOf(empty, [
      photo("tokyo", { capturedAt: at(10, 0, 22), coords: tokyo }), // Thu 22 Oct 10:00 in Tokyo
      photo("hnl", { capturedAt: at(23, 0, 21), offset: minus10, coords: { kind: "present", lat: 21.325, lng: -157.925 } }), // Wed 21 Oct 23:00, -1
      photo("waikiki", { capturedAt: at(10, 0, 22), offset: minus10, coords: { kind: "present", lat: 21.276, lng: -157.827 } }), // Day 2
    ]);
    expect(frame).toEqual({ places: [placeOf(after, "tokyo"), placeOf(after, "hnl")], log: logOf(after, "tokyo").id });
  });

  // map.md, "Map and timeline together": a trip across the date line is one piece.
  it("measures a box across the date line the short way round", () => {
    // Two spots in Fiji about 10 km apart, either side of 180°.
    const { frame, after } = frameOf(empty, [
      photo("east", { capturedAt: at(10, 0, 1), offset: plus12, coords: { kind: "present", lat: -16.8, lng: 179.95 } }),
      photo("west", { capturedAt: at(10, 0, 2), offset: plus12, coords: { kind: "present", lat: -16.8, lng: -179.95 } }),
    ]);
    expect(frame).toEqual({ places: [placeOf(after, "east"), placeOf(after, "west")], log: logOf(after, "east").id });
  });
});

// location-history.md, "The result": "As after a photo import, the map frames the places this
// import placed photos at, from the history or from their neighbours, and one that placed nothing
// leaves the map as it was." A history import adds no photo: it only moves photos between logs.
describe("importFrame after a location history import", () => {
  /** Nara at 10:00, a photo without coordinates at 10:20 and Sapporo at 12:00: the neighbours disagree, so 10:20 has no place. */
  const unplacedBetween = () =>
    imported(empty, [photo("a", { capturedAt: at(10) }), photo("u", { capturedAt: at(10, 20), coords: absent }), photo("b", { capturedAt: at(12), coords: sapporo })]);
  const stayAt = (spot: { lat: number; lng: number }, from: [number, number], to: [number, number]): LocationHistory => ({
    stays: [{ start: instantAt(...from), end: instantAt(...to), lat: spot.lat, lng: spot.lng }],
    points: [],
  });
  const historyFrame = (before: TripContents, history: LocationHistory) => {
    const after = placeFromHistory(before, history, NOW).contents;
    return { after, frame: importFrame(before, after, []) };
  };

  it("frames the place a photo was moved to, from its log, when it joined a log already in the trip", () => {
    const before = unplacedBetween();
    expect(logOf(before, "u").placeId).toBeUndefined();
    const { after, frame } = historyFrame(before, stayAt(nara, [10, 10], [10, 30]));
    expect(logOf(after, "u").id).toBe(logOf(after, "a").id);
    expect(frame).toEqual({ places: [placeOf(after, "a")], log: logOf(after, "a").id });
  });

  it("frames a new place the history made, from the log it moved the photo to", () => {
    const before = unplacedBetween();
    const { after, frame } = historyFrame(before, stayAt(tokyo, [10, 10], [10, 30]));
    expect(placeOf(after, "u")).not.toBe(placeOf(after, "a"));
    expect(frame).toEqual({ places: [placeOf(after, "u")], log: logOf(after, "u").id });
  });

  it("frames nothing when the history placed nothing", () => {
    const before = unplacedBetween();
    const { after, frame } = historyFrame(before, stayAt(tokyo, [15, 0], [16, 0]));
    expect(logOf(after, "u").placeId).toBeUndefined();
    expect(frame).toBeUndefined();
  });
});

describe("importFrame properties", () => {
  const spots = [nara, todaiji, tokyo, sapporo, absent];
  const reading = fc.record({
    contentHash: fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"),
    capturedAt: fc.record({ year: fc.constant(2026), month: fc.constant(10), day: fc.integer({ min: 1, max: 3 }), hour: fc.integer({ min: 0, max: 23 }), minute: fc.constantFrom(0, 20, 40), second: fc.constant(0) }),
    offset: fc.constant(plus9),
    coords: fc.constantFrom(...spots),
    modifiedAt: fc.constant(Date.UTC(2026, 9, 1)),
  });
  const selection = fc.array(reading, { maxLength: 10 }).map((rs) => [...new Map(rs.map((r) => [r.contentHash, r])).values()]);

  it("frames something exactly when the import placed a photo, starting from a log at its first place", () => {
    fc.assert(
      fc.property(selection, (photos) => {
        const { frame, after } = frameOf(empty, photos);
        const placed = after.logs.some((l) => l.placeId !== undefined);
        expect(frame !== undefined).toBe(placed);
        if (!frame) return;
        expect(new Set(frame.places).size).toBe(frame.places.length);
        expect(after.logs.find((l) => l.id === frame.log)?.placeId).toBe(frame.places[0]);
        for (const id of frame.places) expect(after.logs.some((l) => l.placeId === id)).toBe(true);
      }),
    );
  });

  // photo-import.md, "Duplicates": importing the same photos again changes nothing, so it frames nothing.
  it("frames nothing when the same photos are imported again", () => {
    fc.assert(
      fc.property(selection, (photos) => {
        const once = imported(empty, photos);
        expect(frameOf(once, photos).frame).toBeUndefined();
      }),
    );
  });

  it("frames the same whatever order the photos were selected in", () => {
    fc.assert(
      fc.property(selection.chain((photos) => fc.tuple(fc.constant(photos), fc.shuffledSubarray(photos, { minLength: photos.length }))), ([photos, shuffled]) => {
        expect(frameOf(empty, shuffled).frame).toEqual(frameOf(empty, photos).frame);
      }),
    );
  });
});
