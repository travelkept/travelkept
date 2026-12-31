import { describe, expect, it } from "vitest";
import {
  defaultShareOptions, selectAllToShare, shareImageModel,
  type LogId, type PhotoId, type PlaceId, type ShareOptions, type ShareTrip, type TripId,
} from "./index";

// The image is mostly seen on a phone, shrunk to the screen's width (spec/features/sharing.md,
// "Reading it on a phone"): its words are sized by the image's width, and the trip route's stop list
// stands in a block of its own that no number of stops makes smaller.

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
    shapes.map((aspect) => ({ layout, aspect, model: shareImageModel(trip, selectAllToShare(trip), layout, { ...defaultShareOptions, aspect, place: "exact", caption: "Autumn" }, new Map()) })),
  );

  it("has no text too small to read on a phone", () => {
    for (const { model } of models) {
      for (const t of model.texts) expect(t.box.height / model.width, `${t.role} "${t.text}"`).toBeGreaterThanOrEqual(t.role === "mark" ? 0.035 : 0.045);
    }
  });

  it("keeps the stop list inside its block, clear of the map and the photos", () => {
    for (const { model } of models.filter((m) => m.layout === "route")) {
      const { list, map } = model;
      expect(list).toBeDefined();
      if (!list) continue;
      for (const { box } of model.texts.filter((t) => t.role === "stop")) {
        expect(box.y).toBeGreaterThanOrEqual(list.y);
        expect(box.y + box.height).toBeLessThanOrEqual(list.y + list.height);
        expect(box.x + box.width).toBeLessThanOrEqual(list.x + list.width);
      }
      if (map) expect(map.box.y + map.box.height).toBeLessThanOrEqual(list.y);
      for (const p of model.photos) expect(list.y + list.height).toBeLessThanOrEqual(p.box.y);
      if (map) expect(map.box.height).toBeGreaterThan(150);
    }
  });
});

describe("the map of a long trip route", () => {
  it("keeps a dot for every stop, on the map, those left out of the list too", () => {
    const trip = tripOf(40);
    for (const aspect of shapes) {
      const { map } = shareImageModel(trip, selectAllToShare(trip), "route", { ...defaultShareOptions, aspect, place: "exact" }, new Map());
      expect(map?.dots).toHaveLength(40);
      if (!map) continue;
      for (const d of map.dots) {
        expect(d.x).toBeGreaterThanOrEqual(map.box.x);
        expect(d.x).toBeLessThanOrEqual(map.box.x + map.box.width);
        expect(d.y).toBeGreaterThanOrEqual(map.box.y);
        expect(d.y).toBeLessThanOrEqual(map.box.y + map.box.height);
      }
    }
  });
});

describe("a stop list too long for its block", () => {
  it("is laid out in columns and counts the stops it leaves out", () => {
    const trip = tripOf(40);
    const stops = shareImageModel(trip, selectAllToShare(trip), "route", { ...defaultShareOptions, place: "exact" }, new Map()).texts.filter((t) => t.role === "stop");
    expect(new Set(stops.map((s) => s.box.x)).size).toBe(3);
    expect(stops.at(-1)?.text).toBe(`+${String(40 - (stops.length - 1))} more`);
  });
});
