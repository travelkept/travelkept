import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { unwrapLongitudes } from "./index";

// spec/features/map.md, "Map and timeline together": a trip that crosses the date line, or the 0°
// meridian, fits as one piece and its lines take the short way round. One function shifts the
// longitudes by whole turns so the set spans the smallest arc; fitting and lines both use it.

const tokyo = { lat: 35.68, lng: 139.77 };
const honolulu = { lat: 21.31, lng: -157.86 };
const london = { lat: 51.5, lng: -0.13 };
const paris = { lat: 48.86, lng: 2.35 };

const span = (lngs: readonly number[]) => Math.max(...lngs) - Math.min(...lngs);
/** The same meridian: equal after removing whole turns. */
const sameMeridian = (a: number, b: number) => {
  const d = (((a - b) % 360) + 360) % 360;
  return d < 1e-9 || 360 - d < 1e-9;
};
/** The smallest arc that holds every longitude: a full turn less the widest gap between neighbours. */
function smallestSpan(lngs: readonly number[]): number {
  const sorted = lngs.map((l) => ((l % 360) + 360) % 360).sort((a, b) => a - b);
  let widestGap = 360 - ((sorted.at(-1) ?? 0) - (sorted[0] ?? 0));
  for (let i = 1; i < sorted.length; i++) widestGap = Math.max(widestGap, (sorted[i] ?? 0) - (sorted[i - 1] ?? 0));
  return 360 - widestGap;
}

describe("unwrapLongitudes", () => {
  it("keeps a trip across the date line in one piece, Honolulu east of Tokyo", () => {
    const [t, h] = unwrapLongitudes([tokyo, honolulu]);
    if (t === undefined || h === undefined) throw new Error("missing longitudes");
    expect(h).toBeGreaterThan(t);
    expect(h - t).toBeCloseTo(360 - 139.77 - 157.86, 9);
    expect(sameMeridian(t, tokyo.lng)).toBe(true);
    expect(sameMeridian(h, honolulu.lng)).toBe(true);
  });

  it("leaves a trip across the 0° meridian as it is", () => {
    expect(unwrapLongitudes([london, paris])).toEqual([london.lng, paris.lng]);
  });

  it("gives one place its own longitude", () => {
    expect(unwrapLongitudes([tokyo])).toEqual([tokyo.lng]);
  });

  it("gives places all at one point the same longitude", () => {
    const lngs = unwrapLongitudes([honolulu, honolulu, honolulu]);
    expect(lngs).toHaveLength(3);
    expect(new Set(lngs).size).toBe(1);
    expect(sameMeridian(lngs[0] ?? NaN, honolulu.lng)).toBe(true);
  });

  it("gives nothing for no places", () => {
    expect(unwrapLongitudes([])).toEqual([]);
  });

  it("keeps places exactly 180° apart, in floating point, within half a turn", () => {
    // A counterexample found by the property below: two longitudes a hair apart collapse to one
    // once reduced to [0, 360), and the place a hair west of the arc's start jumped a full turn.
    const places = [-4.263256414560601e-13, 179.99999999999977, 179.99999999999972, 0].map((lng) => ({ lat: 0, lng }));
    const lngs = unwrapLongitudes(places);
    places.forEach((p, i) => { expect(sameMeridian(lngs[i] ?? NaN, p.lng), `place ${String(i)}`).toBe(true); });
    expect(span(lngs)).toBeCloseTo(180, 9);
  });

  it("keeps each place on its own meridian, in order, spanning the smallest arc", () => {
    const point = fc.record({ lat: fc.double({ min: -80, max: 80, noNaN: true }), lng: fc.double({ min: -180, max: 180, noNaN: true }) });
    fc.assert(
      fc.property(fc.array(point, { minLength: 1, maxLength: 12 }), (points) => {
        const lngs = unwrapLongitudes(points);
        expect(lngs).toHaveLength(points.length);
        points.forEach((p, i) => { expect(sameMeridian(lngs[i] ?? NaN, p.lng), `place ${String(i)}`).toBe(true); });
        expect(span(lngs)).toBeCloseTo(smallestSpan(points.map((p) => p.lng)), 6);
      }),
    );
  });
});
