import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fitToBox, type Box, type Point } from "./map-fit";

const box = (width: number, height: number, pad = 20): Box => ({ width, height, inset: { top: pad, right: pad, bottom: pad, left: pad } });
const angle = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

const tokyo = { lat: 35.68, lng: 139.77 };
const honolulu = { lat: 21.31, lng: -157.86 };
const nara = { lat: 34.68, lng: 135.84 };

describe("fitToBox", () => {
  it("keeps every point inside the box, clear of the inset", () => {
    const pts = fitToBox([tokyo, honolulu, nara], box(400, 300));
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(p.x).toBeLessThanOrEqual(380 + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(p.y).toBeLessThanOrEqual(280 + 1e-9);
    }
  });

  it("puts north up and east right, across the date line", () => {
    const [t, h] = fitToBox([tokyo, honolulu], box(400, 300));
    if (!t || !h) throw new Error("missing points");
    expect(h.x).toBeGreaterThan(t.x); // Honolulu is east of Tokyo
    expect(h.y).toBeGreaterThan(t.y); // and south of it
  });

  it("does not stretch: a narrower box changes the size, never the shape", () => {
    const coord = fc.record({ lat: fc.double({ min: -70, max: 70, noNaN: true }), lng: fc.double({ min: -180, max: 180, noNaN: true }) });
    fc.assert(
      fc.property(fc.array(coord, { minLength: 3, maxLength: 8 }), fc.integer({ min: 200, max: 1200 }), fc.integer({ min: 200, max: 900 }), (coords, w, h) => {
        const [a1, b1, c1] = fitToBox(coords, box(w, h));
        const [a2, b2, c2] = fitToBox(coords, box(w * 0.6, h));
        if (!a1 || !b1 || !c1 || !a2 || !b2 || !c2) return;
        if (dist(a1, b1) < 1e-6 || dist(a1, c1) < 1e-6) return;
        expect(angle(a2, b2)).toBeCloseTo(angle(a1, b1), 6);
        // Relative, since the ratio can be in the tens of thousands when two points nearly touch.
        expect(dist(a2, c2) / dist(a2, b2) / (dist(a1, c1) / dist(a1, b1))).toBeCloseTo(1, 6);
      }),
    );
  });

  it("centers a single place", () => {
    expect(fitToBox([tokyo], box(400, 300))).toEqual([{ x: 200, y: 150 }]);
  });
});
