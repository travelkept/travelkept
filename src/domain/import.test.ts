import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importPhotos, type ImportResult, type PhotoReading, type TripContents } from "./import";
import type { LogId, Place, PlaceId, TripId } from "./model";
import type { Zone } from "./time";

const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const plus9: Zone = { kind: "offset", minutes: 540 };
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
const empty: TripContents = {
  trip: { id: "trip-1" as TripId, name: "Japan", homeZone: taipei },
  places: [],
  logs: [],
  photos: [],
};
const NOW = 1_000;

// Nara Park, a spot about 33 m away, and Todai-ji's Great Buddha Hall about 1 km away.
const nara = { kind: "present", lat: 34.685, lng: 135.843 } as const;
const naraNearby = { kind: "present", lat: 34.6853, lng: 135.843 } as const;
/** About `meters` north of Nara Park. */
const north = (meters: number) => ({ kind: "present", lat: 34.685 + meters / 111_195, lng: 135.843 }) as const;
const at = (hour: number, minute = 0) => ({ year: 2026, month: 10, day: 1, hour, minute, second: 0 });
const todaiji = { kind: "present", lat: 34.689, lng: 135.8398 } as const;

function photo(hash: string, overrides: Partial<PhotoReading> = {}): PhotoReading {
  return {
    contentHash: hash,
    capturedAt: { year: 2026, month: 10, day: 1, hour: 12, minute: 0, second: 0 },
    offset: plus9,
    coords: nara,
    modifiedAt: Date.UTC(2026, 10, 1),
    ...overrides,
  };
}

/** The trip after applying an import. */
const apply = (c: TripContents, r: ImportResult): TripContents => ({
  ...c,
  places: [...c.places, ...r.places],
  logs: [...c.logs, ...r.logs],
  photos: [...c.photos, ...r.photos],
});

describe("importPhotos", () => {
  it("creates a log at the capture time read in the metadata's offset", () => {
    const { logs } = importPhotos(empty, [photo("a")], NOW);
    expect(logs).toEqual([
      {
        id: "log-a",
        tripId: "trip-1",
        time: { instant: Date.UTC(2026, 9, 1, 3), zone: plus9, zoneSource: "metadata" },
        createdAt: NOW,
        placeId: "place-a",
      },
    ]);
  });

  it("takes the zone from the coordinates when the metadata has no offset, else the trip's", () => {
    const { logs } = importPhotos(empty, [photo("a", { offset: undefined, coordsZone: tokyo }), photo("b", { offset: undefined, coords: { kind: "absent" } })], NOW);
    expect(logs.map((l) => [l.id, l.time.zoneSource, l.time.zone])).toEqual([
      ["log-a", "coordinates", tokyo],
      ["log-b", "trip", taipei],
    ]);
  });

  it("uses the file's modification time when there is no capture time, and flags it", () => {
    const modifiedAt = Date.UTC(2026, 10, 5, 8);
    const result = importPhotos(empty, [photo("a", { capturedAt: undefined, modifiedAt })], NOW);
    expect(result.logs[0]?.time.instant).toBe(modifiedAt);
    expect(result.photos[0]?.timeSource).toBe("file");
    expect(result.review[0]?.reasons).toContain("time-from-file");
  });

  it("keeps a walk across a large site one visit and one inferred place", () => {
    const walk = [0, 40, 80, 120, 160].map((m, i) => photo(`p${String(i)}`, { capturedAt: at(12, i * 5), coords: north(m) }));
    const result = importPhotos(empty, walk, NOW);
    expect(result.places.map((p) => [p.id, p.source])).toEqual([["place-p0", "inferred"]]);
    expect(new Set(result.logs.map((l) => l.placeId))).toEqual(new Set(["place-p0"]));
  });

  it("starts a new place for a visit farther off", () => {
    const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 5), coords: todaiji })], NOW);
    expect(result.logs.map((l) => l.placeId)).toEqual(["place-a", "place-b"]);
  });

  it("puts a later visit to the same spot at the same place", () => {
    const result = importPhotos(empty, [photo("a", { capturedAt: at(9) }), photo("b", { capturedAt: at(12), coords: todaiji }), photo("c", { capturedAt: at(20), coords: naraNearby })], NOW);
    expect(result.logs.map((l) => l.placeId)).toEqual(["place-a", "place-b", "place-a"]);
  });

  it("reuses a place the user chose and does not ask to confirm it", () => {
    const chosen: Place = { id: "hotel" as PlaceId, tripId: empty.trip.id, lat: 34.6851, lng: 135.843, name: "Hotel", source: "search" };
    const result = importPhotos({ ...empty, places: [chosen] }, [photo("a")], NOW);
    expect(result.places).toEqual([]);
    expect(result.logs[0]?.placeId).toBe("hotel");
    expect(result.review).toEqual([]);
  });

  it("tells stripped coordinates apart from missing ones, and places neither", () => {
    const result = importPhotos(empty, [photo("a", { coords: { kind: "stripped" } }), photo("b", { coords: { kind: "absent" } })], NOW);
    expect(result.logs.every((l) => l.placeId === undefined)).toBe(true);
    expect(result.review.map((r) => [r.logId, r.reasons])).toEqual([
      ["log-a", ["location-stripped"]],
      ["log-b", ["no-coordinates"]],
    ]);
  });

  it("suggests the place shared by the logs just before and after an unplaced one", () => {
    const result = importPhotos(
      empty,
      [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(11), coords: { kind: "absent" } }), photo("c", { capturedAt: at(12), coords: naraNearby })],
      NOW,
    );
    expect(result.review.find((r) => r.logId === ("log-b" as LogId))?.suggestedPlaceId).toBe("place-a");
  });

  it("suggests nothing when the neighbors are at different places", () => {
    const result = importPhotos(
      empty,
      [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(11), coords: { kind: "absent" } }), photo("c", { capturedAt: at(12), coords: todaiji })],
      NOW,
    );
    expect(result.review.find((r) => r.logId === ("log-b" as LogId))?.suggestedPlaceId).toBeUndefined();
  });

  it("creates one log for the same photo selected twice or already in the trip", () => {
    const first = importPhotos(empty, [photo("a"), photo("a")], NOW);
    expect(first.logs).toHaveLength(1);
    expect(first.summary.duplicates).toBe(1);
    expect(importPhotos(apply(empty, first), [photo("a")], NOW).logs).toEqual([]);
  });

  it("summarizes placed, time-only and no-metadata photos", () => {
    const result = importPhotos(
      empty,
      [photo("a"), photo("b", { coords: { kind: "stripped" } }), photo("c", { capturedAt: undefined, coords: { kind: "absent" } }), photo("a")],
      NOW,
    );
    expect(result.summary).toEqual({ selected: 4, duplicates: 1, placed: 1, timeOnly: 1, noMetadata: 1 });
  });
});

describe("importPhotos properties", () => {
  const coords = fc.oneof(
    fc.record({ kind: fc.constant("present" as const), lat: fc.double({ min: 34.68, max: 34.7, noNaN: true }), lng: fc.double({ min: 135.83, max: 135.85, noNaN: true }) }),
    fc.constant({ kind: "absent" as const }),
    fc.constant({ kind: "stripped" as const }),
  );
  const reading = fc.record({
    contentHash: fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"),
    capturedAt: fc.option(
      fc.record({ year: fc.constant(2026), month: fc.constant(10), day: fc.integer({ min: 1, max: 3 }), hour: fc.integer({ min: 0, max: 23 }), minute: fc.constant(0), second: fc.constant(0) }),
      { nil: undefined },
    ),
    offset: fc.option(fc.constant(plus9), { nil: undefined }),
    coords,
    modifiedAt: fc.integer({ min: Date.UTC(2026, 9, 1), max: Date.UTC(2026, 9, 4) }),
  });
  // Same content means the same file, so the same reading.
  const selection = fc.array(reading, { maxLength: 12 }).map((rs) => [...new Map(rs.map((r) => [r.contentHash, r])).values()]);

  it("changes nothing when the same photos are imported again", () => {
    fc.assert(
      fc.property(selection, (photos) => {
        const once = apply(empty, importPhotos(empty, photos, NOW));
        const again = importPhotos(once, photos, NOW + 1);
        expect([again.places, again.logs, again.photos, again.review]).toEqual([[], [], [], []]);
      }),
    );
  });

  it("gives the same result whatever order the photos were selected in", () => {
    fc.assert(
      fc.property(selection.chain((photos) => fc.tuple(fc.constant(photos), fc.shuffledSubarray(photos, { minLength: photos.length }))), ([photos, shuffled]) => {
        expect(importPhotos(empty, shuffled, NOW)).toEqual(importPhotos(empty, photos, NOW));
      }),
    );
  });
});
