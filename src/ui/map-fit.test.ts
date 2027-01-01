import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clearOfCorners, fitToBox, hasRoom, type Box, type Point } from "./map-fit";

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

  it("keeps a trip across the 0° meridian in one piece, Paris east of London", () => {
    // Longitudes once ran from 0 to 360, which put London (-0.13) at the far east.
    const [london, paris] = fitToBox([{ lat: 51.5, lng: -0.13 }, { lat: 48.86, lng: 2.35 }], box(400, 300));
    if (!london || !paris) throw new Error("missing points");
    expect(paris.x).toBeGreaterThan(london.x);
  });

  it("does not stretch: a narrower box changes the size, never the shape", () => {
    const coord = fc.record({ lat: fc.double({ min: -70, max: 70, noNaN: true }), lng: fc.double({ min: -180, max: 180, noNaN: true }) });
    fc.assert(
      fc.property(fc.array(coord, { minLength: 3, maxLength: 8 }), fc.integer({ min: 200, max: 1200 }), fc.integer({ min: 200, max: 900 }), (coords, w, h) => {
        const [a1, b1, c1] = fitToBox(coords, box(w, h));
        const [a2, b2, c2] = fitToBox(coords, box(w * 0.6, h));
        if (!a1 || !b1 || !c1 || !a2 || !b2 || !c2) return;
        if (dist(a1, b1) < 1e-6 || dist(a1, c1) < 1e-6) return;
        // Compared as directions: π and -π are the same one, which atan2 gives for a point level with another.
        const turn = angle(a2, b2) - angle(a1, b1);
        expect(Math.atan2(Math.sin(turn), Math.cos(turn))).toBeCloseTo(0, 6);
        // Relative, since the ratio can be in the tens of thousands when two points nearly touch.
        expect(dist(a2, c2) / dist(a2, b2) / (dist(a1, c1) / dist(a1, b1))).toBeCloseTo(1, 6);
      }),
    );
  });

  it("places points too close for a scale at one place, never at NaN", () => {
    // fast-check found it: a span of 1e-322 degrees made the scale Infinity, and 0 × Infinity is NaN.
    const points = fitToBox([{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }, { lat: 0, lng: -1.43e-322 }], box(200, 200));
    for (const p of points) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p).toEqual({ x: 100, y: 100 });
    }
  });

  it("keeps the direction between two places level with each other", () => {
    // A latitude a hair below zero once put atan2 at -π in one box and π in the other.
    const coords = [{ lat: 0, lng: 10 }, { lat: -6e-15, lng: 0 }, { lat: 5, lng: 5 }];
    const [a1, b1] = fitToBox(coords, box(400, 300));
    const [a2, b2] = fitToBox(coords, box(240, 300));
    if (!a1 || !b1 || !a2 || !b2) throw new Error("missing points");
    const turn = angle(a2, b2) - angle(a1, b1);
    expect(Math.atan2(Math.sin(turn), Math.cos(turn))).toBeCloseTo(0, 6);
  });

  it("centers a single place", () => {
    expect(fitToBox([tokyo], box(400, 300))).toEqual([{ x: 200, y: 150 }]);
  });
});

// The drawn map is not asked to fit where nothing is left: MapLibre throws "Invalid LngLat" then.
describe("hasRoom", () => {
  it("is false once the insets take all the width or height, exactly or more", () => {
    expect(hasRoom(box(400, 300))).toBe(true);
    for (const [width, height] of [[400, 40], [400, 39], [40, 300], [39, 300]] as const) {
      expect(hasRoom(box(width, height)), `${String(width)} by ${String(height)}`).toBe(false);
    }
  });
});

describe("clearOfCorners", () => {
  const corner = { left: 300, top: 0, right: 400, bottom: 80 };
  // Two places a fit puts at opposite corners of the room inside the insets.
  const place = (inset: Box["inset"]) => [{ x: 400 - inset.right, y: inset.top }, { x: inset.left, y: 600 - inset.bottom }];
  const start = box(400, 600, 30);

  it("keeps the fit when no marker would lie under a button", () => {
    expect(clearOfCorners(start, [{ ...corner, bottom: 5 }], place)).toEqual(start.inset);
  });

  it("pushes one side, only as far as needed for the marker to clear the button", () => {
    const inset = clearOfCorners(start, [corner], place);
    const [marker] = place(inset);
    if (!marker) throw new Error("no marker");
    // Below the button, or left of it, by the marker's own reach and a small gap.
    expect([marker.y - corner.bottom, corner.left - marker.x].some((gap) => gap > 0 && gap <= 40)).toBe(true);
    expect([inset.left, inset.bottom]).toEqual([30, 30]);
  });

  it("keeps the fit on a map too small to clear the button", () => {
    const tiny = box(100, 60, 20);
    expect(clearOfCorners(tiny, [{ left: 0, top: 0, right: 100, bottom: 60 }], () => [{ x: 50, y: 30 }])).toEqual(tiny.inset);
  });
});
