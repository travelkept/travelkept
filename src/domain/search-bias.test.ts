import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nearBias, searchBias } from "./index";

// spec/features/map.md, "By name": searching is biased "around the places of the current log's day,
// else (when that day has none) all the trip's places, else (when the trip has none) the map's
// current view ... When the chosen places, or the view, reach further than about 60 km from their
// middle (a radius), there is no bias, and the next source is not tried."
//
// Signature, exported from src/domain/index.ts:
//
//   function searchBias(from: {
//     day: readonly { lat: number; lng: number }[];   // the places of the current log's day
//     trip: readonly { lat: number; lng: number }[];  // all the trip's places
//     view?: { west: number; south: number; east: number; north: number } | undefined; // none from the plain drawing
//   }): { lat: number; lng: number } | undefined

const kiyomizu = { lat: 34.9949, lng: 135.785 };
const kyoto = [
  kiyomizu,
  { lat: 35.0394, lng: 135.7292 }, // Kinkaku-ji
  { lat: 34.9671, lng: 135.7727 }, // Fushimi Inari
  { lat: 35.0037, lng: 135.7788 }, // Gion
];
const osaka = { lat: 34.6937, lng: 135.5023 };
const tokyo = { lat: 35.6812, lng: 139.7671 };

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const mean = (points: readonly { lat: number; lng: number }[]) => ({
  lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
  lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
});

/** Two points on one meridian, `apart` km from each other, so each is apart / 2 from their middle. */
const pairApart = (apart: number) => [
  { lat: 35, lng: 135 },
  { lat: 35 + apart / 111.195, lng: 135 },
];

describe("searchBias", () => {
  it("is the place itself when the day has one", () => {
    const bias = searchBias({ day: [tokyo], trip: [tokyo, ...kyoto] });
    expect(bias && km(bias, tokyo)).toBeLessThan(0.01);
  });

  it("is the middle of a day spent in one city", () => {
    const bias = searchBias({ day: kyoto, trip: [...kyoto, tokyo] });
    if (!bias) throw new Error("no bias for a day in Kyoto");
    expect(km(bias, mean(kyoto))).toBeLessThan(3);
  });

  // "... and the next source is not tried": the middle of two cities is countryside.
  it("gives none when the day's places spread wider than about 60 km, without falling back to the trip's", () => {
    expect(searchBias({ day: [kiyomizu, tokyo], trip: kyoto, view: { west: 135.7, south: 34.9, east: 135.8, north: 35.1 } })).toBeUndefined();
  });

  it("gives none for two cities 400 km apart", () => {
    expect(searchBias({ day: [], trip: [osaka, tokyo] })).toBeUndefined();
  });

  it("uses the trip's places when the current day has none", () => {
    const bias = searchBias({ day: [], trip: kyoto, view: { west: 139.6, south: 35.6, east: 139.9, north: 35.75 } });
    if (!bias) throw new Error("no bias from the trip's places");
    expect(km(bias, mean(kyoto))).toBeLessThan(3);
  });

  it("uses the map's view when the trip has no places", () => {
    const bias = searchBias({ day: [], trip: [], view: { west: 139.7, south: 35.65, east: 139.8, north: 35.72 } });
    if (!bias) throw new Error("no bias from the view");
    expect(km(bias, { lat: 35.685, lng: 139.75 })).toBeLessThan(1);
  });

  it("gives none for a view zoomed out past about 60 km", () => {
    expect(searchBias({ day: [], trip: [], view: { west: 130, south: 30, east: 140, north: 40 } })).toBeUndefined();
  });

  it("gives none with no places and no view, as on the plain drawing", () => {
    expect(searchBias({ day: [], trip: [] })).toBeUndefined();
  });

  // "about 60 km from their middle (a radius)": 55 km is within, 65 km is not.
  it("biases places up to about 60 km from their middle, not further", () => {
    expect(searchBias({ day: pairApart(110), trip: [] })).toBeDefined();
    expect(searchBias({ day: pairApart(130), trip: [] })).toBeUndefined();
  });

  it("finds the middle of places across the date line, not the far side of the Earth", () => {
    const bias = searchBias({ day: [{ lat: -16.8, lng: 179.9 }, { lat: -16.9, lng: -179.9 }], trip: [] });
    if (!bias) throw new Error("no bias across the date line");
    expect(km(bias, { lat: -16.85, lng: 180 })).toBeLessThan(5);
    expect(bias.lng).toBeGreaterThanOrEqual(-180);
    expect(bias.lng).toBeLessThanOrEqual(180);
  });

  it("keeps every chosen place within about 60 km of the bias, and does not depend on their order", () => {
    const near = fc.record({
      lat: fc.integer({ min: -400, max: 400 }).map((n) => 35 + n / 1000),
      lng: fc.integer({ min: -400, max: 400 }).map((n) => 135 + n / 1000),
    });
    fc.assert(
      fc.property(fc.array(near, { minLength: 1, maxLength: 8 }), (places) => {
        const bias = searchBias({ day: places, trip: [] });
        const reversed = searchBias({ day: [...places].reverse(), trip: [] });
        if (bias === undefined) {
          expect(reversed).toBeUndefined();
          return;
        }
        for (const p of places) expect(km(bias, p)).toBeLessThan(65);
        expect(reversed && km(reversed, bias)).toBeLessThan(0.001);
      }),
    );
  });
});

// "A near match comes first": results "within that same distance (about 60 km)" of the bias.
describe("nearBias", () => {
  const shanghai = { lat: 31.23, lng: 121.47 };
  it.each([
    ["at the bias", 31.23, 121.47, true],
    ["about 59 km north", 31.23 + 0.53, 121.47, true],
    ["about 61 km north", 31.23 + 0.55, 121.47, false],
    ["in Tokyo", 35.68, 139.77, false],
  ])("%s: %s", (_, lat, lng, near) => {
    expect(nearBias(shanghai, { lat, lng })).toBe(near);
  });
});
