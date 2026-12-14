import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clampZoom, doubleTapZoom, sheetDragOutcome, swipeOutcome, type Zoom } from "./viewer-gesture";

// The phone's photo viewer and sheet (spec/features/timeline.md, "Layout", "On a phone"):
// "Pinching zooms the photo in, up to four times, and double-tapping zooms in where it was tapped,
// or back out; while zoomed in, a finger moves the photo, kept within its edges ... Swiping down
// closes the viewer." The sheet: "Let go past a quarter of the sheet's height, or flicked down, it
// closes; otherwise it springs back."

const photo = { width: 400, height: 300 };
const stage = { width: 400, height: 800 };

const size = fc.record({ width: fc.integer({ min: 1, max: 4000 }), height: fc.integer({ min: 1, max: 4000 }) });
const zoom = fc.record({
  scale: fc.double({ min: -10, max: 20, noNaN: true }),
  x: fc.double({ min: -1e5, max: 1e5, noNaN: true }),
  y: fc.double({ min: -1e5, max: 1e5, noNaN: true }),
});
/** The zoom with -0 read as 0, so a translation that came out as -0 compares as no translation. */
const plain = (z: Zoom): Zoom => ({ scale: z.scale, x: z.x + 0, y: z.y + 0 });
const reach = (photoSide: number, scale: number, stageSide: number) => Math.max(0, (photoSide * scale - stageSide) / 2);

describe("clampZoom", () => {
  it("zooms no further out than the whole photo, and no further in than four times", () => {
    expect(clampZoom({ scale: 0.5, x: 0, y: 0 }, photo, stage).scale).toBe(1);
    expect(clampZoom({ scale: 6, x: 0, y: 0 }, photo, stage).scale).toBe(4);
    expect(clampZoom({ scale: 2, x: 0, y: 0 }, photo, stage).scale).toBe(2);
  });

  it("centres the photo when it is shown whole", () => {
    expect(plain(clampZoom({ scale: 1, x: 120, y: -40 }, photo, stage))).toEqual({ scale: 1, x: 0, y: 0 });
    expect(plain(clampZoom({ scale: 0.3, x: 120, y: -40 }, photo, stage))).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("keeps a zoomed photo's edges at the stage's edges when moved too far", () => {
    // At 2x the photo is 800 wide on a 400 stage: it may move 200 either way, and not up or down
    // while it is 600 high on an 800 stage.
    expect(plain(clampZoom({ scale: 2, x: 500, y: 300 }, photo, stage))).toEqual({ scale: 2, x: 200, y: 0 });
    expect(plain(clampZoom({ scale: 2, x: -500, y: -300 }, photo, stage))).toEqual({ scale: 2, x: -200, y: 0 });
    // At 4x it is 1200 high, so it may move 200 up or down.
    expect(plain(clampZoom({ scale: 4, x: 0, y: -900 }, photo, stage))).toEqual({ scale: 4, x: 0, y: -200 });
  });

  it("leaves a move within the edges as it is", () => {
    expect(plain(clampZoom({ scale: 2, x: 50, y: 0 }, photo, stage))).toEqual({ scale: 2, x: 50, y: 0 });
  });

  it("always gives a scale from one to four and a photo within its edges", () => {
    fc.assert(
      fc.property(zoom, size, size, (z, p, s) => {
        const c = clampZoom(z, p, s);
        expect(c.scale).toBeGreaterThanOrEqual(1);
        expect(c.scale).toBeLessThanOrEqual(4);
        expect(Math.abs(c.x)).toBeLessThanOrEqual(reach(p.width, c.scale, s.width) + 1e-9);
        expect(Math.abs(c.y)).toBeLessThanOrEqual(reach(p.height, c.scale, s.height) + 1e-9);
      }),
    );
  });

  it("changes nothing when applied twice", () => {
    fc.assert(
      fc.property(zoom, size, size, (z, p, s) => {
        const once = clampZoom(z, p, s);
        const twice = clampZoom(once, p, s);
        expect(twice.scale).toBeCloseTo(once.scale, 9);
        expect(twice.x).toBeCloseTo(once.x, 6);
        expect(twice.y).toBeCloseTo(once.y, 6);
      }),
    );
  });
});

describe("doubleTapZoom", () => {
  it("zooms in two and a half times, keeping the tapped point under the finger", () => {
    expect(plain(doubleTapZoom({ scale: 1, x: 0, y: 0 }, { x: 40, y: -20 }))).toEqual({ scale: 2.5, x: -60, y: 30 });
  });

  it("zooms in around the centre when the centre is tapped", () => {
    const z = doubleTapZoom({ scale: 1, x: 0, y: 0 }, { x: 0, y: 0 });
    expect(z.scale).toBe(2.5);
    expect(Math.abs(z.x)).toBe(0);
    expect(Math.abs(z.y)).toBe(0);
  });

  it("zooms back out to the whole photo when zoomed in, wherever it is tapped", () => {
    expect(plain(doubleTapZoom({ scale: 2.5, x: -60, y: 30 }, { x: 10, y: 10 }))).toEqual({ scale: 1, x: 0, y: 0 });
    expect(plain(doubleTapZoom({ scale: 1.2, x: 5, y: 0 }, { x: -100, y: 0 }))).toEqual({ scale: 1, x: 0, y: 0 });
    expect(plain(doubleTapZoom({ scale: 4, x: 300, y: -300 }, { x: 0, y: 0 }))).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("returns to the whole photo after any two double taps from it", () => {
    const point = fc.record({ x: fc.double({ min: -2000, max: 2000, noNaN: true }), y: fc.double({ min: -2000, max: 2000, noNaN: true }) });
    fc.assert(
      fc.property(point, point, (a, b) => {
        const whole: Zoom = { scale: 1, x: 0, y: 0 };
        const zoomedIn = doubleTapZoom(whole, a);
        expect(zoomedIn.scale).toBeGreaterThan(1);
        expect(plain(doubleTapZoom(zoomedIn, b))).toEqual(whole);
      }),
    );
  });
});

describe("swipeOutcome", () => {
  it("goes to the next photo for a swipe left far enough", () => {
    expect(swipeOutcome(-60, 0, 1000)).toBe("next");
    expect(swipeOutcome(-200, 30, 400)).toBe("next");
  });

  it("goes to the previous photo for a swipe right far enough", () => {
    expect(swipeOutcome(60, 0, 1000)).toBe("previous");
    expect(swipeOutcome(200, -30, 400)).toBe("previous");
  });

  it("moves for a short but quick flick sideways", () => {
    expect(swipeOutcome(-40, 0, 40)).toBe("next");
    expect(swipeOutcome(40, 0, 40)).toBe("previous");
  });

  it("does nothing for a short slow move sideways, which springs back", () => {
    expect(swipeOutcome(-50, 0, 1000)).toBe("none");
    expect(swipeOutcome(50, 0, 1000)).toBe("none");
    expect(swipeOutcome(-15, 0, 5)).toBe("none");
  });

  it("closes for a swipe down far enough, or a quick flick down", () => {
    expect(swipeOutcome(0, 100, 2000)).toBe("close");
    expect(swipeOutcome(20, 250, 500)).toBe("close");
    expect(swipeOutcome(0, 50, 50)).toBe("close");
  });

  it("does nothing for a short slow move down", () => {
    expect(swipeOutcome(0, 90, 2000)).toBe("none");
    expect(swipeOutcome(0, 25, 10)).toBe("none");
  });

  it("does nothing for a swipe up, however far or quick", () => {
    fc.assert(
      fc.property(fc.double({ min: 1, max: 5000, noNaN: true }), fc.double({ min: 1, max: 5000, noNaN: true }), (up, ms) => {
        // Mostly upward: the vertical part is the larger.
        expect(swipeOutcome(up / 2, -up, ms)).toBe("none");
      }),
    );
  });

  it("reads a mostly downward swipe as down, not sideways", () => {
    expect(swipeOutcome(-80, 150, 500)).toBe("close");
    expect(swipeOutcome(80, -150, 500)).toBe("none");
  });

  it("treats left and right alike, mirrored", () => {
    const mirror = { next: "previous", previous: "next", close: "close", none: "none" } as const;
    fc.assert(
      fc.property(
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.double({ min: 1, max: 5000, noNaN: true }),
        (dx, dy, ms) => {
          expect(swipeOutcome(-dx, dy, ms)).toBe(mirror[swipeOutcome(dx, dy, ms)]);
        },
      ),
    );
  });
});

describe("sheetDragOutcome", () => {
  const height = 600;

  it("closes when let go past a quarter of the sheet's height", () => {
    expect(sheetDragOutcome(151, 2000, height)).toBe("close");
    expect(sheetDragOutcome(400, 3000, height)).toBe("close");
  });

  it("springs back when let go before a quarter of the sheet's height, slowly", () => {
    expect(sheetDragOutcome(149, 2000, height)).toBe("stay");
    expect(sheetDragOutcome(30, 10, height)).toBe("stay");
    expect(sheetDragOutcome(0, 100, height)).toBe("stay");
  });

  it("closes for a short quick flick down", () => {
    expect(sheetDragOutcome(60, 50, height)).toBe("close");
  });

  it("springs back after a drag up", () => {
    expect(sheetDragOutcome(-300, 50, height)).toBe("stay");
  });

  it("closes for any longer drag if it closes for a shorter one in the same time", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 2000, noNaN: true }),
        fc.double({ min: 0, max: 2000, noNaN: true }),
        fc.double({ min: 1, max: 5000, noNaN: true }),
        fc.integer({ min: 100, max: 2000 }),
        (a, extra, ms, h) => {
          if (sheetDragOutcome(a, ms, h) === "close") expect(sheetDragOutcome(a + extra, ms, h)).toBe("close");
        },
      ),
    );
  });
});
