import { describe, expect, it } from "vitest";
import {
  defaultShareOptions, selectAllToShare, shareImageModel,
  type LogId, type PhotoId, type PlaceId, type ShareOptions, type ShareTrip, type TripId,
} from "./index";

// The image is mostly seen on a phone, shrunk to the screen's width (spec/features/sharing.md,
// "Reading it on a phone", as the PR 7 plan changes it): its words are sized by the image's width,
// and the trip route draws at most 16 numbered tiles, 12 at 1:1, merging points past that, so no
// number of logs makes its tiles or words smaller. (The stop list and its "+N more" are gone.)
// The TravelKept mark and, on a trip route's map, the map's credit are the only small words
// (the route-map plan: the credit is 0.024 of the image's width).

/** `n` stops, each a log with a photo at its own named place, far enough apart for a trip route. */
function tripOf(n: number): ShareTrip {
  const at = (i: number) => ({ instant: Date.UTC(2026, 9, 22, i), zone: { kind: "offset", minutes: 0 } as const, zoneSource: "metadata" as const });
  const ids = Array.from({ length: n }, (_, i) => String(i));
  return {
    name: "Japan",
    places: ids.map((i) => ({ id: `p${i}` as PlaceId, tripId: "t" as TripId, lat: 30 + Number(i) / 5, lng: 135, name: `Temple ${i}`, source: "search" as const })),
    logs: ids.map((i) => ({ id: `l${i}` as LogId, tripId: "t" as TripId, time: at(Number(i)), createdAt: 0, placeId: `p${i}` as PlaceId })),
    photos: ids.map((i) => ({ id: `ph${i}` as PhotoId, logId: `l${i}` as LogId, time: at(Number(i)), onDevice: true })),
  };
}

const shapes: ShareOptions["aspect"][] = ["1:1", "4:5", "9:16"];

describe.each([1, 4, 9, 40])("the image of %i stops", (n) => {
  const trip = tripOf(n);
  const models = (["postcard", "route", "collage"] as const).flatMap((layout) =>
    shapes.map((aspect) => ({ layout, aspect, model: shareImageModel(trip, selectAllToShare(trip), layout, { ...defaultShareOptions, aspect, place: "exact", caption: "Autumn" }, new Map(), { kind: "drawn" }) })),
  );

  it("has no text too small to read on a phone", () => {
    for (const { model } of models) {
      for (const t of model.texts) expect(t.box.height / model.width, `${t.role} "${t.text}"`).toBeGreaterThanOrEqual(t.role === "mark" ? 0.035 : 0.045);
    }
  });

  // One log is no trip route, so only two or more are measured.
  it("keeps a trip route's tiles no smaller for more logs, within the cap", () => {
    for (const { model, aspect } of models.filter((m) => m.layout === "route" && n >= 2)) {
      expect(model.route).toBeDefined();
      const tiles = model.route?.tiles ?? [];
      expect(tiles.length).toBeLessThanOrEqual(aspect === "1:1" ? 12 : 16);
      for (const t of tiles) expect(Math.min(t.box.width, t.box.height) / model.width, `tile ${String(t.number)} at ${aspect}`).toBeGreaterThanOrEqual(0.08);
    }
  });
});

describe("a long trip route", () => {
  it("draws at most 16 numbered tiles, 12 at 1:1, and labels the merged ones '+N'", () => {
    const trip = tripOf(40);
    for (const aspect of shapes) {
      const { route, texts } = shareImageModel(trip, selectAllToShare(trip), "route", { ...defaultShareOptions, aspect, place: "exact" }, new Map(), { kind: "drawn" });
      expect(route?.tiles).toHaveLength(aspect === "1:1" ? 12 : 16);
      expect(route?.dots).toHaveLength(aspect === "1:1" ? 12 : 16);
      expect(texts.some((t) => t.role === "tile-label" && / \+\d+$/.test(t.text))).toBe(true);
    }
  });
});

describe("a trip route on the map", () => {
  it("writes the map's credit small, and every other word but the mark large enough to read", () => {
    const trip = tripOf(9);
    for (const aspect of shapes) {
      const model = shareImageModel(trip, selectAllToShare(trip), "route", { ...defaultShareOptions, aspect, place: "exact" }, new Map(), { kind: "map", credit: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" });
      const credit = model.texts.find((t) => t.role === "credit");
      expect(credit, aspect).toBeDefined();
      expect((credit?.box.height ?? 0) / model.width, aspect).toBeGreaterThanOrEqual(0.023);
      expect((credit?.box.height ?? 0) / model.width, aspect).toBeLessThan(0.035);
      for (const t of model.texts.filter((x) => x.role !== "credit")) expect(t.box.height / model.width, `${t.role} "${t.text}" at ${aspect}`).toBeGreaterThanOrEqual(t.role === "mark" ? 0.035 : 0.045);
    }
  });
});
