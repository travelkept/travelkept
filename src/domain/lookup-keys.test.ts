import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cellKey, covers, pointKey } from "./index";

// Keeping place lookups on the device (the plan's "PR B FINAL design (PM 09:08)", approved by the
// user; spec/features/map.md, "Map provider", "What is sent"; spec/features/sharing.md, "Cities"):
// where a kept answer lives, and when a kept circle answers a point.
//
// - Each nearby-places answer is kept per exact point (6 decimals, about 0.1 m).
// - A complete circle (Photon asked 100 m and gave at most 15 results, or an Overpass answer) answers
//   any later point whose 75 m circle lies inside it: distance(point, centre) + 75 <= radius.
// - A city is kept per 4-decimal cell (about 11 m).
//
// Signatures, exported from src/domain/index.ts (proposed; the file is src/domain/lookup-memory.ts):
//
//   function pointKey(point: { lat: number; lng: number }): string        // the point to 6 decimals
//   function cellKey(point: { lat: number; lng: number }): string         // the point to 4 decimals
//   // Whether a kept circle holds everything within `reachMeters` (75 by default) of `point`.
//   function covers(circle: { centre: { lat: number; lng: number }; radiusMeters: number }, point: { lat: number; lng: number }, reachMeters?: number): boolean
//   type LookupKind = "poi" | "circle" | "city";
//   interface LookupMemory {
//     // What is kept under `key`, with when it was written, recording `trip` among those that asked;
//     // undefined when nothing is. A kept "nothing" is { value: undefined }.
//     get(kind: LookupKind, key: string, trip: TripId): Promise<{ value: unknown; writtenAt: number } | undefined>;
//     // Every entry of a kind, for finding a circle that holds a point.
//     list(kind: LookupKind): Promise<{ key: string; value: unknown; writtenAt: number }[]>;
//     put(kind: LookupKind, key: string, value: unknown, trip: TripId): Promise<void>;
//     forget(kind: LookupKind, key: string): Promise<void>;
//     // Removes `trip` from every entry and deletes the entries left with none (a permanent deletion).
//     dropTrip(trip: TripId): Promise<void>;
//     // Moves `from`'s tags to `to` (a trip kept under a new identifier).
//     retag(from: TripId, to: TripId): Promise<void>;
//   }
//
// The store is tested in src/storage/lookup-store.test.ts, the wrappers in
// src/providers/kept-lookups.test.ts. Searches are not kept.

const METERS_PER_DEGREE = 111_195;
/** A point `north` and `east` metres from `from`. */
const offset = (from: { lat: number; lng: number }, north: number, east: number) => ({
  lat: from.lat + north / METERS_PER_DEGREE,
  lng: from.lng + east / (METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180)),
});
const temple = { lat: 31.20803, lng: 121.46417 };
const gugong = { lat: 39.9163, lng: 116.3972 };

describe("pointKey: the exact point", () => {
  it("is the same for the same point, asked twice", () => {
    expect(pointKey(temple)).toBe(pointKey({ ...temple }));
  });

  it("is another key a metre away", () => {
    expect(pointKey({ lat: temple.lat + 0.00001, lng: temple.lng })).not.toBe(pointKey(temple));
  });

  it("is the same below a tenth of a metre", () => {
    expect(pointKey({ lat: temple.lat + 0.0000001, lng: temple.lng - 0.0000001 })).toBe(pointKey(temple));
  });

  it("is equal for two points exactly when they agree to 6 decimals", () => {
    const inside = fc.double({ min: -0.4, max: 0.4, noNaN: true });
    fc.assert(
      fc.property(fc.integer({ min: -89_000_000, max: 89_000_000 }), fc.integer({ min: -179_000_000, max: 179_000_000 }), inside, inside, fc.integer({ min: -2, max: 2 }), fc.integer({ min: -2, max: 2 }), inside, inside, (la, ln, dLat, dLng, stepLat, stepLng, eLat, eLng) => {
        const a = { lat: (la + dLat) / 1e6, lng: (ln + dLng) / 1e6 };
        const b = { lat: (la + stepLat + eLat) / 1e6, lng: (ln + stepLng + eLng) / 1e6 };
        expect(pointKey(a) === pointKey(b)).toBe(stepLat === 0 && stepLng === 0);
      }),
    );
  });

  it("differs from the point's city cell", () => {
    expect(pointKey(temple)).not.toBe(cellKey(temple));
  });
});

describe("covers: a kept circle answering a point", () => {
  const circle = { centre: gugong, radiusMeters: 100 };

  it("covers its own centre", () => {
    expect(covers(circle, gugong)).toBe(true);
  });

  // The PM's cases: 20 m from the centre is answered locally; 30 m is asked, since 30 + 75 > 100.
  it("covers a point 20 m from the centre", () => {
    expect(covers(circle, offset(gugong, 20, 0))).toBe(true);
    expect(covers(circle, offset(gugong, 0, -20))).toBe(true);
  });

  it("does not cover a point 30 m from the centre", () => {
    expect(covers(circle, offset(gugong, 30, 0))).toBe(false);
    expect(covers(circle, offset(gugong, -21, 21.5))).toBe(false);
  });

  // An Overpass answer asked within 75 m is a complete circle of 75 m: it answers its own point only.
  it("a circle of 75 m covers only its centre", () => {
    expect(covers({ centre: gugong, radiusMeters: 75 }, gugong)).toBe(true);
    expect(covers({ centre: gugong, radiusMeters: 75 }, offset(gugong, 2, 0))).toBe(false);
  });

  it("takes the reach asked for", () => {
    expect(covers(circle, offset(gugong, 40, 0), 50)).toBe(true);
    expect(covers(circle, offset(gugong, 60, 0), 50)).toBe(false);
  });

  // Property: covers exactly when distance + 75 <= radius (half a metre either side left to the
  // distance formula).
  it("covers a point exactly when its distance from the centre plus 75 m is within the radius", () => {
    fc.assert(fc.property(
      fc.double({ min: -70, max: 70, noNaN: true }), fc.double({ min: -179, max: 179, noNaN: true }),
      fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }), fc.double({ min: 0, max: 60, noNaN: true }), fc.integer({ min: 75, max: 200 }),
      (la, ln, angle, meters, radius) => {
        const centre = { lat: la, lng: ln };
        fc.pre(Math.abs(meters + 75 - radius) > 0.5);
        const point = offset(centre, meters * Math.cos(angle), meters * Math.sin(angle));
        expect(covers({ centre, radiusMeters: radius }, point)).toBe(meters + 75 <= radius);
      },
    ));
  });
});

describe("cellKey: about 11 m", () => {
  const taipei101 = { lat: 25.034, lng: 121.5645 };

  // "Two city lookups 5 m apart make one request" when they fall in one cell.
  it("gives points a few metres apart, in one 4-decimal cell, the same key", () => {
    expect(cellKey({ lat: 25.03402, lng: 121.56451 })).toBe(cellKey(taipei101));
    expect(cellKey({ lat: 25.03398, lng: 121.56449 })).toBe(cellKey(taipei101));
  });

  it("gives a point 0.0002° away another key", () => {
    expect(cellKey({ lat: 25.0342, lng: 121.5645 })).not.toBe(cellKey(taipei101));
    expect(cellKey({ lat: 25.034, lng: 121.5647 })).not.toBe(cellKey(taipei101));
  });

  it("is equal for two points exactly when they agree to 4 decimals", () => {
    const inside = fc.double({ min: -0.4, max: 0.4, noNaN: true });
    fc.assert(
      fc.property(fc.integer({ min: -890_000, max: 890_000 }), fc.integer({ min: -1_790_000, max: 1_790_000 }), inside, inside, fc.integer({ min: -2, max: 2 }), fc.integer({ min: -2, max: 2 }), inside, inside, (la, ln, dLat, dLng, stepLat, stepLng, eLat, eLng) => {
        const a = { lat: (la + dLat) / 1e4, lng: (ln + dLng) / 1e4 };
        const b = { lat: (la + stepLat + eLat) / 1e4, lng: (ln + stepLng + eLng) / 1e4 };
        expect(cellKey(a) === cellKey(b)).toBe(stepLat === 0 && stepLng === 0);
      }),
    );
  });
});
