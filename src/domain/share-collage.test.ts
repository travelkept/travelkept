import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  collagePhotos,
  defaultShareOptions,
  layoutFits,
  noSelection,
  selectAllToShare,
  shareImageModel,
  toggleShareLog,
  type LogId,
  type PhotoId,
  type ShareImageModel,
  type ShareOptions,
  type ShareTrip,
  type TripId,
} from "./index";

// The collage, filled (spec/features/sharing.md, "Step 2", "Options", as the PR 7 plan, "What the
// user sees" item 4, changes it): 3 to 9 photos, the first 9 ticked in time order, with no count to
// choose; no margins or empty cells at any count and shape; the caption and the mark over the
// photos. It needs 3 photos. The screens are in tests/e2e/both-share-collage.spec.ts.
//
// New surface, exported from src/domain/index.ts:
//
//   // The collage's photos: the first 9 ticked photos on this device, in time order.
//   function collagePhotos(trip, selection): PhotoId[]
//   // layoutFits(trip, selection).collage: { fits: true } with 3 photos or more, else
//   //   { fits: false, why: "photos", need: 3, have }
//   // shareImageModel(trip, selection, "collage", options, known).photos: one box per photo, the
//   //   boxes tiling the whole image.

const tripId = "trip-1" as TripId;
const zone = { kind: "offset", minutes: 480 } as const;
const at = (i: number) => ({ instant: Date.UTC(2026, 11, 5, 1, 0) + i * 60_000, zone, zoneSource: "metadata" as const });

/** One log per photo, `n` of them, and one photo with no copy here after the second. */
function tripOf(n: number): ShareTrip {
  return {
    name: "China",
    places: [],
    logs: Array.from({ length: n }, (_, i) => ({ id: `l${String(i)}` as LogId, tripId, time: at(i * 10), createdAt: i })),
    photos: [
      ...Array.from({ length: n }, (_, i) => ({ id: `ph${String(i)}` as PhotoId, logId: `l${String(i)}` as LogId, time: at(i * 10), onDevice: true })),
      ...(n >= 2 ? [{ id: "away" as PhotoId, logId: "l1" as LogId, time: at(11), onDevice: false }] : []),
    ],
  };
}
const options = (extra: Partial<ShareOptions> = {}): ShareOptions => ({ ...defaultShareOptions, ...extra });
const aspects = ["1:1", "4:5", "9:16"] as const;

describe("whether a collage fits", () => {
  it("fits 3 photos", () => {
    const t = tripOf(3);
    expect(layoutFits(t, selectAllToShare(t)).collage).toEqual({ fits: true });
  });

  it("says it needs 3 photos with 2, a photo not on this device not counted", () => {
    const t = tripOf(2);
    expect(layoutFits(t, selectAllToShare(t)).collage).toEqual({ fits: false, why: "photos", need: 3, have: 2 });
  });

  it("says so with nothing ticked", () => {
    expect(layoutFits(tripOf(4), noSelection).collage).toEqual({ fits: false, why: "photos", need: 3, have: 0 });
  });
});

describe("a collage's photos", () => {
  it("are every ticked photo from 3 to 9, in time order", () => {
    for (let n = 3; n <= 9; n++) {
      const t = tripOf(n);
      expect(collagePhotos(t, selectAllToShare(t))).toEqual(Array.from({ length: n }, (_, i) => `ph${String(i)}`));
    }
  });

  it("are the first 9 ticked when more are", () => {
    const t = tripOf(14);
    expect(collagePhotos(t, selectAllToShare(t))).toEqual(Array.from({ length: 9 }, (_, i) => `ph${String(i)}`));
  });

  it("are the first 9 of those ticked, in time order, whatever order they were ticked in", () => {
    const t = tripOf(14);
    const s = [13, 2, 7, 0, 11, 5, 9, 1, 12, 3, 8].reduce((sel, i) => toggleShareLog(t, sel, `l${String(i)}` as LogId), noSelection);
    expect(collagePhotos(t, s)).toEqual(["ph0", "ph1", "ph2", "ph3", "ph5", "ph7", "ph8", "ph9", "ph11"]);
  });

  it("are the photos the image draws", () => {
    const t = tripOf(12);
    expect(shareImageModel(t, selectAllToShare(t), "collage", options(), new Map(), { kind: "drawn" }).photos.map((p) => p.id)).toEqual(collagePhotos(t, selectAllToShare(t)));
  });
});

const tol = 0.5;
function expectTiled(m: ShareImageModel, n: number): void {
  const boxes = m.photos.map((p) => p.box);
  expect(boxes).toHaveLength(n);
  for (const b of boxes) {
    expect(b.width).toBeGreaterThan(0);
    expect(b.height).toBeGreaterThan(0);
    expect(b.x).toBeGreaterThanOrEqual(-tol);
    expect(b.y).toBeGreaterThanOrEqual(-tol);
    expect(b.x + b.width).toBeLessThanOrEqual(m.width + tol);
    expect(b.y + b.height).toBeLessThanOrEqual(m.height + tol);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]];
      if (!a || !b) continue;
      const apart = a.x + a.width <= b.x + tol || b.x + b.width <= a.x + tol || a.y + a.height <= b.y + tol || b.y + b.height <= a.y + tol;
      expect(apart, `photos ${String(i)} and ${String(j)} overlap`).toBe(true);
    }
  }
  // Inside the image and not overlapping, so covering it exactly when their areas add up to it.
  const area = boxes.reduce((sum, b) => sum + b.width * b.height, 0);
  expect(Math.abs(area - m.width * m.height) / (m.width * m.height)).toBeLessThan(0.002);
}

describe("a collage's tiles", () => {
  for (const aspect of aspects) {
    it(`cover the whole ${aspect} image with no gap or overlap, for 3 to 9 photos`, () => {
      for (let n = 3; n <= 9; n++) {
        const t = tripOf(n);
        expectTiled(shareImageModel(t, selectAllToShare(t), "collage", options({ aspect }), new Map(), { kind: "drawn" }), n);
      }
    });
  }

  it("cover the image for any count, shape and choices", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 20 }),
        fc.constantFrom(...aspects),
        fc.boolean(),
        fc.constantFrom("", "Autumn in Beijing"),
        fc.constantFrom("light" as const, "dark" as const),
        (n, aspect, mark, caption, theme) => {
          const t = tripOf(n);
          expectTiled(shareImageModel(t, selectAllToShare(t), "collage", options({ aspect, mark, caption, theme }), new Map(), { kind: "drawn" }), Math.min(n, 9));
        },
      ),
    );
  });

  it("carry the caption and the mark over the photos, inside the image", () => {
    const t = tripOf(5);
    const m = shareImageModel(t, selectAllToShare(t), "collage", options({ caption: "Autumn in Beijing" }), new Map(), { kind: "drawn" });
    expect(m.texts.map((x) => x.role)).toEqual(["caption", "mark"]);
    for (const { box } of m.texts) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(m.width);
      expect(box.y + box.height).toBeLessThanOrEqual(m.height);
    }
  });
});
